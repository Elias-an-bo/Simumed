import type { Subscription } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { cancelReplacedAtProvider, isUniqueViolation } from "./assinar";
import { sendRenewalInvoice, sendRenewalReminder, sendRoutineSummary, type RoutineCounts } from "./emails";
import { getPendingCounts } from "./pendencias";
import { addMonths, annualRenewalStep } from "./regras";
import { ownerOf } from "./webhook";

const DAY_MS = 86_400_000;
const TZ = "America/Sao_Paulo";

/** Dia civil de Brasília ("AAAA-MM-DD"): chave de uma execução do resumo por dia. */
const saoPauloDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

/**
 * Cancela PENDING com mais de 7 dias (e as faturas abertas). A atualização é condicional: uma assinatura
 * ativada nesse meio tempo não é tocada. O provedor só é chamado depois de gravar.
 */
async function cancelStalePending(now: Date): Promise<number> {
  const stale = await prisma.subscription.findMany({
    where: { status: "PENDING", createdAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } },
    select: { id: true, mpPreapprovalId: true },
  });
  let canceled = 0;
  for (const s of stale) {
    try {
      const done = await prisma.$transaction(async (tx) => {
        const { count } = await tx.subscription.updateMany({
          where: { id: s.id, status: "PENDING" },
          data: { status: "CANCELED", canceledAt: now, cancelReason: "pendente há mais de 7 dias" },
        });
        if (count !== 1) return false;
        await tx.invoice.updateMany({ where: { subscriptionId: s.id, status: "OPEN" }, data: { status: "CANCELED" } });
        await tx.subscriptionEvent.create({ data: { subscriptionId: s.id, type: "status", message: "Cadastro pendente cancelado após 7 dias sem pagamento" } });
        return true;
      });
      if (!done) continue;
      canceled++;
      if (s.mpPreapprovalId) await cancelReplacedAtProvider([{ id: s.id, mpPreapprovalId: s.mpPreapprovalId }]);
    } catch (e) {
      console.error("[rotina] falha ao cancelar pendente:", e instanceof Error ? e.message : "erro");
    }
  }
  return canceled;
}

async function notifyOwner(sub: Subscription, send: (to: string, name: string) => Promise<boolean>) {
  const owner = await ownerOf(sub);
  if (owner) await send(owner.email, owner.name);
}

async function renewals(now: Date): Promise<Pick<RoutineCounts, "renewalInvoices" | "reminders" | "expired">> {
  const out = { renewalInvoices: 0, reminders: 0, expired: 0 };
  const subs = await prisma.subscription.findMany({
    where: {
      billing: { in: ["ANNUAL", "INVOICED"] },
      status: { in: ["ACTIVE", "PAST_DUE"] },
      currentPeriodEnd: { not: null, lte: new Date(now.getTime() + 30 * DAY_MS) },
    },
    include: { invoices: { where: { status: "OPEN" }, orderBy: { createdAt: "desc" } } },
  });
  for (const base of subs) {
    const end = base.currentPeriodEnd!;
    // só conta como renovação a fatura aberta que cobre um período depois do atual
    const renewal = base.invoices.find((i) => i.periodEnd > end) ?? null;
    const info = (amountCents: number, dueAt: Date) => ({ tierName: base.tierName, amountCents, dueAt, invoiced: base.billing === "INVOICED" });
    try {
      const step = annualRenewalStep(base, renewal !== null, now);
      if (step === "create-invoice") {
        const created = await prisma
          .$transaction(async (tx) => {
            const inv = await tx.invoice.create({
              data: { subscriptionId: base.id, amountCents: base.priceCents, periodStart: end, periodEnd: addMonths(end, 12), dueAt: end },
            });
            await tx.subscriptionEvent.create({
              data: { subscriptionId: base.id, type: "invoice", message: `Fatura de renovação nº ${inv.number} gerada`, dedupeKey: `renewal-invoice:${base.id}:${end.toISOString()}` },
            });
            return inv;
          })
          .catch((e) => {
            if (isUniqueViolation(e)) return null; // outra execução já criou esta renovação
            throw e;
          });
        if (created) {
          out.renewalInvoices++;
          await notifyOwner(base, (to, name) => sendRenewalInvoice(to, name, info(created.amountCents, created.dueAt)));
        }
      } else if (step === "remind" && renewal) {
        const first = await prisma.subscriptionEvent
          .create({ data: { subscriptionId: base.id, type: "invoice", message: "Lembrete de renovação enviado", dedupeKey: `renewal-reminder:${base.id}:${end.toISOString()}` } })
          .then(() => true)
          .catch((e) => {
            if (isUniqueViolation(e)) return false;
            throw e;
          });
        if (first) {
          out.reminders++;
          await notifyOwner(base, (to, name) => sendRenewalReminder(to, name, info(renewal.amountCents, renewal.dueAt)));
        }
      } else if (step === "expire") {
        const { count } = await prisma.subscription.updateMany({
          // currentPeriodEnd: se a renovação foi paga depois da leitura, o período já andou e a assinatura não expira
          where: { id: base.id, status: { in: ["ACTIVE", "PAST_DUE"] }, currentPeriodEnd: end },
          data: { status: "EXPIRED" },
        });
        if (count === 1) {
          out.expired++;
          await prisma.subscriptionEvent.create({ data: { subscriptionId: base.id, type: "status", message: "Plano expirado: renovação não paga 15 dias após o fim do período" } });
        }
      }
    } catch (e) {
      console.error("[rotina] falha na renovação:", e instanceof Error ? e.message : "erro");
    }
  }
  return out;
}

/** Rotina diária (idempotente): cancela pendentes antigas, renova/lembra/expira planos anuais e faturados e manda o resumo. */
export async function runDailyRoutine(now = new Date()): Promise<RoutineCounts> {
  const pendingCanceled = await cancelStalePending(now);
  const ren = await renewals(now);
  const counts: RoutineCounts = { pendingCanceled, ...ren };

  const pending = await getPendingCounts(now);
  const hasNews = Object.values(pending).some((n) => n > 0) || Object.values(counts).some((n) => n > 0);
  if (hasNews) {
    // a linha do dia é a trava: quem a insere manda o resumo; se o envio falha, libera para outra tentativa
    const day = saoPauloDay(now);
    const won = await prisma.routineRun
      .create({ data: { day } })
      .then(() => true)
      .catch((e) => {
        if (isUniqueViolation(e)) return false;
        throw e;
      });
    if (won && !(await sendRoutineSummary(pending, counts))) await prisma.routineRun.deleteMany({ where: { day } });
  }
  return counts;
}
