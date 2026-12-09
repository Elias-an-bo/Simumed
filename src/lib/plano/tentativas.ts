import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { SignupError } from "./erros";

const ABANDONED_MS = 2 * 60_000;
const SEP = "|";
const RELEASED = "liberada";

/**
 * Trava de tentativa de cobrança. `scope` identifica o que está sendo cobrado
 * ("attempt:<assinatura>" ou "invoice-attempt:<fatura>").
 *
 * n = tentativas liberadas + 1. A trava é um SubscriptionEvent com dedupeKey "<scope>:<n>", gravado antes de
 * chamar o provedor: enquanto a tentativa n está em andamento, qualquer outra chamada calcula o mesmo n e
 * esbarra no índice único (P2002 → "busy"). Ao terminar, grava-se um evento de resultado (sem dedupeKey):
 *  - `retry: true` (recusa) libera a trava: a próxima tentativa usa n + 1;
 *  - `retry: false` (aceita pelo provedor) mantém a trava para sempre: nenhuma outra chamada cobra de novo.
 * Se `fn` lança, o resultado é incerto e a trava fica até vencer. Trava sem resultado há mais de 2 minutos
 * é considerada abandonada (a função morreu) e é liberada.
 */
export async function withAttempt<T>(subscriptionId: string, scope: string, fn: (n: number) => Promise<{ value: T; retry: boolean }>): Promise<T> {
  const prefix = `${scope}:`;
  const [locks, results] = await Promise.all([
    prisma.subscriptionEvent.findMany({ where: { subscriptionId, type: "attempt", dedupeKey: { startsWith: prefix } }, select: { dedupeKey: true, createdAt: true } }),
    prisma.subscriptionEvent.findMany({ where: { subscriptionId, type: "attempt-result", message: { startsWith: prefix } }, select: { message: true } }),
  ]);
  const answered = new Set(results.map((r) => r.message.split(SEP)[0]));
  const released = new Set(results.filter((r) => r.message.endsWith(`${SEP}${RELEASED}`)).map((r) => r.message.split(SEP)[0]));
  const now = Date.now();
  for (const l of locks) {
    const key = l.dedupeKey!;
    if (answered.has(key) || now - l.createdAt.getTime() < ABANDONED_MS) continue;
    await prisma.subscriptionEvent
      .create({ data: { subscriptionId, type: "attempt-result", message: `${key}${SEP}${RELEASED}`, dedupeKey: `${key}:abandoned` } })
      .catch((e) => {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      });
    released.add(key);
  }

  const n = released.size + 1;
  const key = `${prefix}${n}`;
  try {
    await prisma.subscriptionEvent.create({ data: { subscriptionId, type: "attempt", message: `Tentativa ${n}`, dedupeKey: key } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new SignupError("busy", "Pagamento já em processamento. Aguarde alguns segundos.");
    }
    throw e;
  }

  const { value, retry } = await fn(n);
  await prisma.subscriptionEvent
    .create({ data: { subscriptionId, type: "attempt-result", message: `${key}${SEP}${retry ? RELEASED : "aceita"}` } })
    .catch((e) => console.error("[plano] falha ao registrar resultado da tentativa:", e instanceof Error ? e.message : "erro"));
  return value;
}
