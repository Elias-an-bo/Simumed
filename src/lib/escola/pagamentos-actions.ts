"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { getPaymentProvider } from "@/lib/payments";
import { sendCancellationConfirmed } from "@/lib/plano/emails";
import { canCancel } from "@/lib/plano/regras";
import { rateLimit } from "@/lib/security/rate-limit";
import { type ActionResult, NOT_FOUND, fail } from "./guard";
import { getCurrentSubscription } from "./queries";
import { requireSchool } from "./session";

const OWNER_ONLY = "Só o responsável da instituição pode fazer isso.";
const CANCEL_FAILED = "Não conseguimos cancelar agora. Tente de novo em instantes.";
const CARD_FAILED = "Não conseguimos atualizar o cartão. Confira os dados ou use outro cartão.";

const IN_PROGRESS = "Cancelamento já em andamento.";
const LOCK_STALE_MS = 2 * 60_000;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

export async function cancelSubscriptionAction(): Promise<ActionResult> {
  const session = await requireSchool();
  if (session.user.role !== "OWNER") return fail(OWNER_ONLY);
  const institutionId = session.institution.id;
  const sub = await getCurrentSubscription(institutionId);
  if (!sub) return fail(NOT_FOUND);
  const rule = canCancel(sub, session.user.role, new Date());
  if (!rule.ok) return fail(rule.reason);
  if (!sub.mpPreapprovalId) return fail(CANCEL_FAILED);

  // trava contra clique duplo e duas abas: só uma chamada chega ao provedor
  const lockKey = `cancel:${sub.id}`;
  const insertLock = () =>
    prisma.subscriptionEvent.create({
      data: { subscriptionId: sub.id, type: "cancel", message: "Cancelamento pedido pela escola", dedupeKey: lockKey },
    });
  try {
    await insertLock();
  } catch (e) {
    if (!isUnique(e)) throw e;
    // trava mais velha que a janela é de uma chamada que morreu no meio: libera e tenta de novo uma vez
    const lock = await prisma.subscriptionEvent.findUnique({ where: { dedupeKey: lockKey }, select: { createdAt: true } });
    const cutoff = new Date(Date.now() - LOCK_STALE_MS);
    if (!lock || lock.createdAt >= cutoff) return fail(IN_PROGRESS);
    await prisma.subscriptionEvent.deleteMany({ where: { dedupeKey: lockKey, createdAt: { lt: cutoff } } });
    try {
      await insertLock();
    } catch (e2) {
      if (isUnique(e2)) return fail(IN_PROGRESS);
      throw e2;
    }
  }

  try {
    await getPaymentProvider().cancelSubscription(sub.mpPreapprovalId);
  } catch (e) {
    console.error("[escola] erro ao cancelar assinatura:", e instanceof Error ? e.message : "falha");
    await prisma.subscriptionEvent.deleteMany({ where: { dedupeKey: lockKey } });
    return fail(CANCEL_FAILED);
  }

  const now = new Date();
  await prisma.subscription.updateMany({
    where: { id: sub.id, institutionId, status: { in: ["ACTIVE", "PAST_DUE"] } },
    data: { status: "CANCELED", canceledAt: now, cancelReason: "cancelada pela escola" },
  });
  try {
    await sendCancellationConfirmed(session.user.email, session.user.name, sub.tierName, now);
  } catch (e) {
    console.error("[escola] e-mail de cancelamento falhou:", e instanceof Error ? e.message : "falha");
  }
  revalidatePath("/area-da-escola", "layout");
  return { ok: true };
}

export async function updateCardAction(token: string): Promise<ActionResult> {
  const session = await requireSchool();
  if (session.user.role !== "OWNER") return fail(OWNER_ONLY);
  const institutionId = session.institution.id;
  const cardToken = typeof token === "string" ? token : "";
  if (cardToken.length < 1 || cardToken.length > 200) return fail(CARD_FAILED);

  const sub = await getCurrentSubscription(institutionId);
  if (!sub) return fail(NOT_FOUND);
  if (sub.billing !== "MONTHLY_CARD" || (sub.status !== "ACTIVE" && sub.status !== "PAST_DUE") || !sub.mpPreapprovalId) {
    return fail("O cartão só pode ser trocado em plano mensal ativo.");
  }
  // contra teste de cartões
  if (!rateLimit(`card-update:${institutionId}`, 5, 60 * 60_000)) return fail("Muitas tentativas. Tente de novo em uma hora.");

  try {
    await getPaymentProvider().updateSubscriptionCard(sub.mpPreapprovalId, cardToken);
  } catch (e) {
    // o erro do provedor não carrega o corpo; mesmo assim, só a mensagem é logada
    console.error("[escola] erro ao trocar cartão:", e instanceof Error ? e.message : "falha");
    return fail(CARD_FAILED);
  }
  await prisma.subscriptionEvent.create({ data: { subscriptionId: sub.id, type: "card", message: "Cartão atualizado pela escola" } });
  revalidatePath("/area-da-escola/pagamentos");
  return { ok: true };
}
