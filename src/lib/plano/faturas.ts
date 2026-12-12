import type { InvoiceStatus } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { getPaymentProvider, MP_CARD_STATUS_MESSAGE } from "@/lib/payments";
import type { CardData, PaymentMethodValue } from "@/lib/payments/types";
import { getSettings } from "@/lib/settings";
import { activateSubscription } from "./assinar";
import { SignupError } from "./erros";
import { withAttempt } from "./tentativas";

/** Cria (ou recria) a cobrança de uma fatura aberta. Mesmo desenho de `startPayment` dos pedidos. */
export async function payInvoice(
  invoiceId: string,
  method: PaymentMethodValue,
  card?: CardData,
): Promise<{ status: InvoiceStatus; paymentStatus: string | null; message?: string }> {
  const settings = await getSettings();
  const load = async () => {
    const inv = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { subscription: { include: { institution: true, termsAcceptedBy: true } } },
    });
    if (!inv || inv.status !== "OPEN" || inv.subscription.status === "CANCELED") {
      throw new SignupError("not-payable", "Esta fatura não está aguardando pagamento.");
    }
    return inv;
  };
  const first = await load();
  if (method === "CARD") {
    if (!card) throw new SignupError("not-payable", "Preencha os dados do cartão.");
    if (card.installments > settings.maxInstallments) throw new SignupError("not-payable", `Parcelamento máximo: ${settings.maxInstallments}×.`);
  }

  return withAttempt(first.subscriptionId, `invoice-attempt:${invoiceId}`, async (n) => {
    const inv = await load();
    const { subscription: sub } = inv;
    const owner = sub.termsAcceptedBy;
    if (!owner) throw new SignupError("not-payable", "Esta assinatura não tem responsável cadastrado.");
    const i = sub.institution;

    let message: string | undefined;
    try {
      const r = await getPaymentProvider().createPayment(
        {
          id: inv.id,
          number: inv.number,
          totalCents: inv.amountCents,
          customerName: owner.name,
          customerEmail: owner.email,
          customerDocument: i.cnpj,
          cep: i.cep,
          street: i.street,
          streetNumber: i.streetNumber,
          district: i.district,
          city: i.city,
          state: i.state,
          description: `Fatura ${inv.number} — Plano de Manutenção Simumed`,
          externalReference: `fatura:${inv.id}`,
        },
        method,
        card,
        n,
      );
      await prisma.invoice.update({
        where: { id: invoiceId },
        data: {
          method,
          paymentId: r.providerId,
          paymentStatus: r.status,
          installments: method === "CARD" && card ? card.installments : 1,
          pixQrCode: r.pix?.qrCode ?? null,
          pixQrCodeBase64: r.pix?.qrCodeBase64 ?? null,
          pixExpiresAt: r.pix?.expiresAt ?? null,
          boletoUrl: r.boletoUrl ?? null,
        },
      });
      if (r.status === "approved") {
        await applyInvoicePayment(invoiceId, { id: r.providerId, status: r.status, statusDetail: r.statusDetail });
      } else if (r.status === "rejected") {
        await prisma.subscriptionEvent.create({ data: { subscriptionId: sub.id, type: "payment", message: `Fatura ${inv.number}: cartão recusado (${r.statusDetail ?? "sem detalhe"})` } });
        message = MP_CARD_STATUS_MESSAGE[r.statusDetail ?? ""] ?? "Pagamento recusado. Tente outro cartão, Pix ou boleto.";
      }
    } catch (e) {
      console.error("[faturas] falha ao criar pagamento:", e instanceof Error ? e.message : "erro");
      await prisma.subscriptionEvent.create({ data: { subscriptionId: sub.id, type: "payment", message: `Fatura ${inv.number}: falha ao criar a cobrança no intermediador` } });
      message = "Não conseguimos gerar a cobrança agora. Tente de novo em instantes ou escolha outra forma de pagamento.";
    }
    const fresh = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    return { value: { status: fresh.status, paymentStatus: fresh.paymentStatus, message }, retry: fresh.status !== "PAID" };
  });
}

/**
 * Aplica um pagamento a uma fatura. Idempotente: a mesma notificação (id + status) só conta uma vez.
 * Aprovada → PAID. Assinatura PENDING é ativada; fatura de renovação avança o período (nunca para trás).
 */
export async function applyInvoicePayment(
  invoiceId: string,
  payment: { id: string; status: string; statusDetail?: string | null },
  opts: { method?: PaymentMethodValue } = {},
): Promise<{ changed: boolean }> {
  const changed = await prisma
    .$transaction(async (tx) => {
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { subscription: true } });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: inv.subscriptionId,
          type: "payment",
          message: `Fatura ${inv.number}, pagamento ${payment.id}: ${payment.status}${payment.statusDetail ? ` (${payment.statusDetail})` : ""}`,
          dedupeKey: `pay:${payment.id}:${payment.status}`,
        },
      });
      const current = !inv.paymentId || inv.paymentId === payment.id;
      if (!current && payment.status !== "approved") return false;
      const approved = payment.status === "approved";
      const becomesPaid = approved && inv.status === "OPEN";
      // segundo pagamento aprovado numa fatura já paga: mantém o id do primeiro (é o que se estorna se preciso)
      const duplicate = approved && !current && inv.status === "PAID";
      if (!duplicate) {
        await tx.invoice.update({
          where: { id: invoiceId },
          data: {
            paymentStatus: payment.status,
            ...(approved && inv.paymentId !== payment.id ? { paymentId: payment.id } : {}),
            ...(becomesPaid ? { status: "PAID", paidAt: new Date(), ...(opts.method ? { method: opts.method } : {}) } : {}),
          },
        });
      }
      const review = (message: string) =>
        tx.subscriptionEvent.create({ data: { subscriptionId: inv.subscriptionId, type: "manual-review", message } });
      if (duplicate) {
        await review(`Pagamento em duplicidade: a fatura ${inv.number} já estava paga (pagamento ${inv.paymentId ?? "sem id"}) e o pagamento ${payment.id} também foi aprovado. Estorne o pagamento ${payment.id}.`);
      }
      if (approved && inv.status === "CANCELED") {
        await review(`Pagamento ${payment.id} aprovado em fatura ${inv.number} cancelada. Estorne o pagamento no Mercado Pago.`);
      }
      const sub = inv.subscription;
      if (approved && inv.status !== "CANCELED" && sub.status === "CANCELED") {
        await review(`Pagamento ${payment.id} aprovado na fatura ${inv.number} de assinatura cancelada. Estorne o pagamento no Mercado Pago.`);
      }
      if (becomesPaid && sub.startedAt && sub.status !== "CANCELED" && sub.status !== "PENDING") {
        const end = sub.currentPeriodEnd && sub.currentPeriodEnd > inv.periodEnd ? sub.currentPeriodEnd : inv.periodEnd;
        const start = sub.currentPeriodStart && sub.currentPeriodStart > inv.periodStart ? sub.currentPeriodStart : inv.periodStart;
        await tx.subscription.update({
          where: { id: sub.id },
          data: {
            currentPeriodEnd: end,
            currentPeriodStart: start,
          },
        });
        // Reativação decidida no banco, depois da trava da linha: uma expiração concorrente (rotina diária) não prevalece.
        await tx.subscription.updateMany({ where: { id: sub.id, status: { in: ["EXPIRED", "PAST_DUE"] } }, data: { status: "ACTIVE" } });
      }
      return true;
    })
    .catch((e) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false; // notificação repetida
      throw e;
    });

  // Fora da transação e também em repetições: se uma chamada anterior caiu antes de ativar, esta termina o serviço.
  if (payment.status === "approved") {
    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { status: true, subscriptionId: true } });
    if (inv?.status === "PAID") await activateSubscription(inv.subscriptionId);
  }
  return { changed };
}

const METHODS: PaymentMethodValue[] = ["PIX", "CARD", "BOLETO"];

/**
 * Baixa manual feita pelo painel (pagamento recebido fora do site): mesmo caminho do pagamento online aprovado,
 * para as duas formas não se afastarem. Idempotente: fatura já paga não muda; cancelada é recusada.
 */
export async function markInvoicePaid(invoiceId: string, method: PaymentMethodValue): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!METHODS.includes(method)) return { ok: false, error: "Forma de pagamento inválida." };
  const inv = await prisma.invoice.findUnique({ where: { id: String(invoiceId) }, select: { id: true, status: true } });
  if (!inv) return { ok: false, error: "Fatura não encontrada." };
  if (inv.status === "PAID") return { ok: true };
  if (inv.status === "CANCELED") return { ok: false, error: "Esta fatura está cancelada e não pode ser baixada." };
  await applyInvoicePayment(inv.id, { id: `manual-${inv.id}`, status: "approved", statusDetail: "baixa manual no painel" }, { method });
  return { ok: true };
}
