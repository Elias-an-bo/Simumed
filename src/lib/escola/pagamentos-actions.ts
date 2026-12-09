"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getPaymentProvider } from "@/lib/payments";
import { cancelSubscriptionCore } from "@/lib/plano/cancelar";
import { canCancel } from "@/lib/plano/regras";
import { rateLimit } from "@/lib/security/rate-limit";
import { type ActionResult, NOT_FOUND, fail } from "./guard";
import { getCurrentSubscription } from "./queries";
import { requireSchool } from "./session";

const OWNER_ONLY = "Só o responsável da instituição pode fazer isso.";
const CANCEL_FAILED = "Não conseguimos cancelar agora. Tente de novo em instantes.";
const CARD_FAILED = "Não conseguimos atualizar o cartão. Confira os dados ou use outro cartão.";

export async function cancelSubscriptionAction(): Promise<ActionResult> {
  const session = await requireSchool();
  if (session.user.role !== "OWNER") return fail(OWNER_ONLY);
  const institutionId = session.institution.id;
  const sub = await getCurrentSubscription(institutionId);
  if (!sub) return fail(NOT_FOUND);
  const rule = canCancel(sub, session.user.role, new Date());
  if (!rule.ok) return fail(rule.reason);
  if (!sub.mpPreapprovalId) return fail(CANCEL_FAILED);

  const r = await cancelSubscriptionCore(sub, {
    lockMessage: "Cancelamento pedido pela escola",
    reason: "cancelada pela escola",
    fromStatuses: ["ACTIVE", "PAST_DUE"],
    failMessage: CANCEL_FAILED,
    notify: { email: session.user.email, name: session.user.name },
    institutionId,
  });
  if (!r.ok) return fail(r.error);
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
