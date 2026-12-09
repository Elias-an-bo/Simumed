import { Prisma, type SubscriptionStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { getPaymentProvider } from "@/lib/payments";
import { sendCancellationConfirmed } from "./emails";

export const CANCEL_IN_PROGRESS = "Cancelamento já em andamento.";
const LOCK_STALE_MS = 2 * 60_000;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

export type CancelOptions = {
  /** Texto do evento-trava (fica no histórico). */
  lockMessage: string;
  /** Vai para `cancelReason`. */
  reason: string;
  /** Só assinaturas nestes estados passam para CANCELED. */
  fromStatuses: SubscriptionStatus[];
  /** Mensagem devolvida quando o provedor falha (nada muda). */
  failMessage: string;
  /** Quem recebe a confirmação por e-mail; null não envia. */
  notify: { email: string; name: string } | null;
  /** Também cancela as faturas abertas da assinatura. */
  cancelOpenInvoices?: boolean;
  /** Restringe a atualização à instituição (a escola nunca cancela plano de outra). */
  institutionId?: string;
};

type CancelTarget = { id: string; tierName: string; billing: string; mpPreapprovalId: string | null };

/**
 * Núcleo do cancelamento, usado pela escola e pelo painel:
 * trava contra clique duplo (evento com dedupeKey `cancel:<id>`; mais velha que 2 minutos é de uma chamada que morreu),
 * cancelamento no provedor (só plano mensal com assinatura criada lá), troca condicional para CANCELED e e-mail.
 * Se o provedor falhar, nada muda e a trava é liberada.
 */
export async function cancelSubscriptionCore(sub: CancelTarget, opts: CancelOptions): Promise<{ ok: true } | { ok: false; error: string }> {
  const lockKey = `cancel:${sub.id}`;
  const insertLock = () => prisma.subscriptionEvent.create({ data: { subscriptionId: sub.id, type: "cancel", message: opts.lockMessage, dedupeKey: lockKey } });
  try {
    await insertLock();
  } catch (e) {
    if (!isUnique(e)) throw e;
    // trava mais velha que a janela é de uma chamada que morreu no meio: libera e tenta de novo uma vez
    const lock = await prisma.subscriptionEvent.findUnique({ where: { dedupeKey: lockKey }, select: { createdAt: true } });
    const cutoff = new Date(Date.now() - LOCK_STALE_MS);
    if (!lock || lock.createdAt >= cutoff) return { ok: false, error: CANCEL_IN_PROGRESS };
    await prisma.subscriptionEvent.deleteMany({ where: { dedupeKey: lockKey, createdAt: { lt: cutoff } } });
    try {
      await insertLock();
    } catch (e2) {
      if (isUnique(e2)) return { ok: false, error: CANCEL_IN_PROGRESS };
      throw e2;
    }
  }

  if (sub.billing === "MONTHLY_CARD" && sub.mpPreapprovalId) {
    try {
      await getPaymentProvider().cancelSubscription(sub.mpPreapprovalId);
    } catch (e) {
      console.error("[plano] erro ao cancelar assinatura:", e instanceof Error ? e.message : "falha");
      await prisma.subscriptionEvent.deleteMany({ where: { dedupeKey: lockKey } });
      return { ok: false, error: opts.failMessage };
    }
  }

  const now = new Date();
  const changed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.subscription.updateMany({
      where: { id: sub.id, ...(opts.institutionId ? { institutionId: opts.institutionId } : {}), status: { in: opts.fromStatuses } },
      data: { status: "CANCELED", canceledAt: now, cancelReason: opts.reason },
    });
    if (count === 1 && opts.cancelOpenInvoices) {
      await tx.invoice.updateMany({ where: { subscriptionId: sub.id, status: "OPEN" }, data: { status: "CANCELED" } });
    }
    return count === 1;
  });
  if (changed && opts.notify) {
    try {
      await sendCancellationConfirmed(opts.notify.email, opts.notify.name, sub.tierName, now);
    } catch (e) {
      console.error("[plano] e-mail de cancelamento falhou:", e instanceof Error ? e.message : "falha");
    }
  }
  return { ok: true };
}
