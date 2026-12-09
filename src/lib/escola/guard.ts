import { getCurrentSubscription } from "./queries";

export const NOT_FOUND = "Não encontrado.";
export const EXPIRED_MSG = "Plano vencido: a área está só para consulta.";
export const PENDING_MSG = "Seu plano ainda não está ativo: conclua o pagamento para usar a área.";

export type ActionResult = { ok: true } | { ok: false; error: string };
export const fail = (error: string) => ({ ok: false, error }) as const;

/** Mensagem de bloqueio se a instituição não pode alterar nada (só ACTIVE e PAST_DUE escrevem). */
export function writeBlock(sub: { status: string } | null): string | null {
  if (!sub) return PENDING_MSG;
  return sub.status === "ACTIVE" || sub.status === "PAST_DUE" ? null : EXPIRED_MSG;
}

export async function institutionWriteBlock(institutionId: string) {
  return writeBlock(await getCurrentSubscription(institutionId));
}
