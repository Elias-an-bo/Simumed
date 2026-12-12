/**
 * Notificações do Mercado Pago sobre a assinatura do plano. Tudo aqui é idempotente e tolera ordem trocada:
 * o estado vem sempre da consulta ao provedor (nunca do corpo da notificação), cada efeito grava um
 * SubscriptionEvent com dedupeKey na mesma transação, o período nunca anda para trás e CANCELED nunca
 * volta sozinho para ACTIVE.
 */
import { Prisma, type Subscription } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { siteUrl } from "@/lib/email/templates";
import { getPaymentProvider } from "@/lib/payments";
import type { AuthorizedPayment, ProviderSubscription } from "@/lib/payments/types";
import { activateSubscription } from "./assinar";
import { sendPaymentFailed } from "./emails";
import { applyInvoicePayment } from "./faturas";
import { addMonths, nextSubscriptionStatus } from "./regras";

export type WebhookResult = { ok: true } | { ignored: true };

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const isCancelledAtProvider = (status: string) => status === "cancelled" || status === "canceled";

/** Trava a linha da assinatura até o fim da transação: notificações simultâneas se aplicam uma depois da outra. */
async function lockSubscription(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE id = ${id} FOR UPDATE`;
}

/**
 * Aplica o estado da preapproval à assinatura. O evento (id + status) é o registro e a trava dos efeitos
 * colaterais; a transição de status é recalculada a cada notificação, a partir da linha travada e da leitura
 * atual do provedor, e é idempotente por construção.
 */
export async function applyPreapprovalUpdate(subscriptionId: string, pre: ProviderSubscription, now = new Date()): Promise<{ changed: boolean }> {
  const changed = await prisma.$transaction(async (tx) => {
    await lockSubscription(tx, subscriptionId); // antes do insert: a chave estrangeira do evento já seguraria a linha em modo compartilhado (deadlock)
    const { count } = await tx.subscriptionEvent.createMany({
      data: [{ subscriptionId, type: "status", message: `Mercado Pago: assinatura ${pre.id} ${pre.status}`, dedupeKey: `pre:${pre.id}:${pre.status}` }],
      skipDuplicates: true,
    });
    const cur = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    // recusada antes de ativar: a assinatura se encerra e a escola assina de novo (o vínculo fica)
    const status = pre.status === "rejected" && cur.status === "PENDING" ? "cancelled" : pre.status;
    const next = nextSubscriptionStatus(cur.status, { kind: "preapproval", status });
    // PENDING → ACTIVE é feito por activateSubscription (datas, e-mail), fora da transação
    if (next !== cur.status && !(cur.status === "PENDING" && next === "ACTIVE")) {
      await tx.subscription.update({
        where: { id: subscriptionId },
        data: { status: next, ...(next === "CANCELED" ? { canceledAt: now, cancelReason: "cancelada no Mercado Pago" } : {}) },
      });
    }
    return count === 1;
  });

  // Também em repetições: se uma chamada anterior caiu antes de ativar, esta termina o serviço. No-op fora de PENDING.
  if (pre.status === "authorized") await activateSubscription(subscriptionId, now);
  return { changed };
}

export async function ownerOf(sub: Subscription) {
  return (
    (sub.termsAcceptedById && (await prisma.clientUser.findFirst({ where: { id: sub.termsAcceptedById, removedAt: null } }))) ||
    (await prisma.clientUser.findFirst({ where: { institutionId: sub.institutionId, role: "OWNER", removedAt: null }, orderBy: { createdAt: "asc" } }))
  );
}

/** Aplica uma cobrança recorrente. Aprovada → fatura paga e período; recusada → PAST_DUE e um e-mail por cobrança. */
export async function applyAuthorizedPayment(subscriptionId: string, ap: AuthorizedPayment, now = new Date()): Promise<{ changed: boolean }> {
  const approved = ap.paymentStatus === "approved";
  const failed = !approved && (ap.status === "recycling" || ap.paymentStatus === "rejected");

  let canceledCharged = false;
  const changed = await prisma
    .$transaction(async (tx) => {
      await lockSubscription(tx, subscriptionId);
      const { count } = await tx.subscriptionEvent.createMany({
        data: [
          {
            subscriptionId,
            type: "payment",
            message: `Mercado Pago: cobrança ${ap.id} ${ap.status}${ap.paymentStatus ? ` (pagamento ${ap.paymentStatus})` : ""}`,
            dedupeKey: `ap:${ap.id}:${ap.status}:${ap.paymentStatus ?? "-"}`,
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0) return false; // notificação repetida
      if (!approved && !failed) return true; // outros estados (agendada, pendente...) só ficam no registro
      const sub = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
      const next = nextSubscriptionStatus(sub.status, { kind: "charge", approved });
      const data: Prisma.SubscriptionUpdateInput = {};
      // PENDING → ACTIVE é feito por activateSubscription (datas, e-mail), fora da transação
      if (next !== sub.status && !(sub.status === "PENDING" && next === "ACTIVE")) data.status = next;

      if (approved) {
        const existing = await tx.invoice.findUnique({ where: { authorizedPaymentId: ap.id } });
        if (!existing) {
          const start = ap.debitDate ?? now;
          await tx.invoice.create({
            data: {
              subscriptionId,
              amountCents: ap.amountCents > 0 ? ap.amountCents : sub.priceCents,
              periodStart: start,
              periodEnd: addMonths(start, 1),
              dueAt: start,
              status: "PAID",
              method: "CARD",
              paymentStatus: "approved",
              paidAt: now,
              authorizedPaymentId: ap.id,
            },
          });
        } else if (existing.status === "OPEN") {
          await tx.invoice.update({ where: { id: existing.id }, data: { status: "PAID", paymentStatus: "approved", paidAt: now } });
        }
        // o período só avança para uma cobrança posterior ao início atual (cobrança antiga atrasada não recua)
        if ((sub.status === "ACTIVE" || sub.status === "PAST_DUE") && ap.debitDate && (!sub.currentPeriodStart || ap.debitDate > sub.currentPeriodStart)) {
          const end = addMonths(ap.debitDate, 1);
          data.currentPeriodStart = ap.debitDate;
          data.currentPeriodEnd = sub.currentPeriodEnd && sub.currentPeriodEnd > end ? sub.currentPeriodEnd : end;
        }
        if (sub.status === "CANCELED") {
          await tx.subscriptionEvent.create({
            data: { subscriptionId, type: "manual-review", message: `Cobrança ${ap.id} aprovada em assinatura cancelada. Estorne o pagamento no Mercado Pago.` },
          });
          canceledCharged = true;
        }
      }
      if (Object.keys(data).length > 0) await tx.subscription.update({ where: { id: subscriptionId }, data });
      return true;
    })
    .catch((e) => {
      if (isUniqueViolation(e)) return false; // corrida pela mesma fatura (authorizedPaymentId único): a outra aplicou
      throw e;
    });

  if (canceledCharged) {
    // o provedor ainda cobra uma assinatura que já foi cancelada aqui: encerra a preapproval (falha vira revisão manual)
    const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId }, select: { mpPreapprovalId: true } });
    if (sub?.mpPreapprovalId) await cancelOrphan(subscriptionId, { id: sub.mpPreapprovalId, status: "authorized", externalReference: subscriptionId, nextPaymentDate: null });
  }
  if (approved) await activateSubscription(subscriptionId, now);

  if (failed) {
    const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId } });
    if (sub?.status === "PAST_DUE") {
      // um e-mail por cobrança, qualquer que seja o status (tentativas recicladas não reenviam)
      const first = await prisma.subscriptionEvent
        .create({ data: { subscriptionId, type: "note", message: `Aviso de cobrança recusada enviado (cobrança ${ap.id})`, dedupeKey: `ap-mail:${ap.id}` } })
        .then(() => true, (e) => {
          if (isUniqueViolation(e)) return false;
          throw e;
        });
      if (first) {
        try {
          const user = await ownerOf(sub);
          if (user) await sendPaymentFailed(user.email, user.name, sub.tierName, `${siteUrl()}/area-da-escola`);
        } catch (e) {
          console.error("[plano] falha ao enviar aviso de cobrança recusada:", e instanceof Error ? e.message : "erro");
        }
      }
    }
  }
  return { changed };
}

/** Preapproval extra (duplicada, ou aberta depois do cancelamento): cancela no provedor, sem tocar na assinatura. */
async function cancelOrphan(subscriptionId: string, pre: ProviderSubscription) {
  if (isCancelledAtProvider(pre.status)) return;
  const dedupeKey = `orphan:${pre.id}`;
  if (await prisma.subscriptionEvent.findUnique({ where: { dedupeKey } })) return;
  let message: string;
  let type = "payment";
  try {
    await getPaymentProvider().cancelSubscription(pre.id);
    message = `Assinatura extra ${pre.id} no Mercado Pago cancelada no provedor (não é a vigente desta assinatura)`;
  } catch (e) {
    console.error("[plano] falha ao cancelar assinatura extra no provedor:", e instanceof Error ? e.message : "erro");
    message = `Assinatura extra ${pre.id} no Mercado Pago NÃO foi cancelada; revisar manualmente para evitar cobrança`;
    type = "manual-review";
  }
  await prisma.subscriptionEvent.create({ data: { subscriptionId, type, message, dedupeKey } }).catch((e) => {
    if (!isUniqueViolation(e)) throw e;
  });
}

/**
 * Acha a assinatura da preapproval (por vínculo ou external_reference), ligando-a quando ainda não há vínculo.
 * Devolve null quando não há assinatura para ela ou quando era uma preapproval extra (cancelada aqui).
 */
async function locate(pre: ProviderSubscription): Promise<Subscription | null> {
  let sub = await prisma.subscription.findUnique({ where: { mpPreapprovalId: pre.id } });
  if (!sub && pre.externalReference) sub = await prisma.subscription.findUnique({ where: { id: pre.externalReference } });
  if (!sub) return null;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (sub.mpPreapprovalId === pre.id) {
      if (sub.status === "CANCELED" && pre.status === "authorized") {
        await cancelOrphan(sub.id, pre);
        return null;
      }
      return sub;
    }
    if (sub.mpPreapprovalId) {
      await cancelOrphan(sub.id, pre); // vinculada a outra
      return null;
    }
    if (sub.status !== "PENDING") {
      if (sub.status === "CANCELED" && pre.status === "authorized") await cancelOrphan(sub.id, pre);
      return null;
    }
    const { count } = await prisma.subscription.updateMany({ where: { id: sub.id, status: "PENDING", mpPreapprovalId: null }, data: { mpPreapprovalId: pre.id } });
    sub = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    if (count === 1) return sub;
  }
  return null;
}

export async function handlePreapprovalNotification(preapprovalId: string, now = new Date()): Promise<WebhookResult> {
  const pre = await getPaymentProvider().getSubscription(preapprovalId);
  const sub = await locate(pre);
  if (!sub) return { ignored: true };
  await applyPreapprovalUpdate(sub.id, pre, now);
  return { ok: true };
}

export async function handleAuthorizedPaymentNotification(authorizedPaymentId: string, now = new Date()): Promise<WebhookResult> {
  const provider = getPaymentProvider();
  const ap = await provider.getAuthorizedPayment(authorizedPaymentId);
  let sub = await prisma.subscription.findUnique({ where: { mpPreapprovalId: ap.preapprovalId } });
  // a cobrança pode chegar antes do vínculo: não a descarta
  if (!sub) sub = await locate(await provider.getSubscription(ap.preapprovalId));
  if (!sub) return { ignored: true };
  await applyAuthorizedPayment(sub.id, ap, now);
  return { ok: true };
}

export async function handleInvoicePayment(
  invoiceId: string,
  payment: { id: string; status: string; statusDetail?: string | null },
): Promise<WebhookResult> {
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true } });
  if (!inv) return { ignored: true };
  await applyInvoicePayment(inv.id, payment);
  return { ok: true };
}
