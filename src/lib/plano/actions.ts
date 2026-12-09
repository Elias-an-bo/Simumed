import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSchoolSession } from "@/lib/escola/session";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";
import { paymentsConfigured } from "@/lib/store-mode";
import { payInvoice } from "./faturas";
import { payMonthly, SignupError, startSignup } from "./assinar";
import { signupSchema } from "./schema";

export type ApiResult = { status: number; body: Record<string, unknown> };

const TEN_MIN = 10 * 60_000;
const TOO_MANY: ApiResult = { status: 429, body: { error: "Muitas tentativas seguidas. Aguarde alguns minutos." } };
const BAD_REQUEST: ApiResult = { status: 400, body: { error: "Requisição inválida." } };
const GENERIC: ApiResult = { status: 500, body: { error: "Não foi possível concluir agora. Tente novamente em instantes." } };
const NOT_FOUND: ApiResult = { status: 404, body: { error: "Não encontrado." } };
const OFFLINE: ApiResult = { status: 503, body: { error: "O pagamento online está indisponível no momento. Peça uma proposta e retornamos em até 1 dia útil." } };

/** Comparação em tempo constante de dois tokens (tamanhos diferentes não casam). */
export function tokenMatches(expected: string, given: unknown): boolean {
  if (typeof given !== "string" || given.length === 0 || given.length > 200) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getSubscriptionWithToken(id: unknown, token: unknown) {
  if (typeof id !== "string" || id.length === 0 || id.length > 64) return null;
  const sub = await prisma.subscription.findUnique({ where: { id } });
  return sub && tokenMatches(sub.accessToken, token) ? sub : null;
}

export function getActiveTiers() {
  return prisma.planTier.findMany({ where: { active: true }, orderBy: { position: "asc" } });
}

const SIGNUP_STATUS: Record<SignupError["code"], number> = {
  busy: 409,
  "already-active": 409,
  "email-other-institution": 409,
  "tier-unavailable": 400,
  "not-payable": 409,
};

/** Erro conhecido volta com a mensagem (pt-BR, segura); qualquer outro vira mensagem genérica e só `e.message` é logado. */
function failure(e: unknown, scope: string): ApiResult {
  if (e instanceof SignupError) return { status: SIGNUP_STATUS[e.code], body: { error: e.message, code: e.code } };
  console.error(`[${scope}] erro inesperado:`, e instanceof Error ? e.message : "erro");
  return GENERIC;
}

const cardStepSchema = z.object({
  step: z.literal("cartao"),
  subscriptionId: z.string().min(1).max(64),
  accessToken: z.string().min(1).max(200),
  token: z.string().min(1).max(200),
});

async function signupImpl(raw: unknown, headers: Headers): Promise<ApiResult> {
  if (!raw || typeof raw !== "object") return BAD_REQUEST;
  const body = raw as Record<string, unknown>;
  const ip = clientIp(headers);
  if (!paymentsConfigured()) return OFFLINE;

  if (body.step === "dados") {
    if (!rateLimit(`signup:${ip}`, 5, TEN_MIN)) return TOO_MANY;
    // campo-isca preenchido: robô; resposta genérica e nada é gravado
    if (typeof body.website === "string" && body.website !== "") return { status: 400, body: { error: "Não foi possível concluir o cadastro." } };
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".") || "form";
        if (!fields[key]) fields[key] = issue.message;
      }
      return { status: 400, body: { error: "Confira os campos destacados.", fields } };
    }
    try {
      const r = await startSignup(parsed.data, ip);
      return { status: 200, body: { subscriptionId: r.subscriptionId, accessToken: r.accessToken, invoiceId: r.invoiceId } };
    } catch (e) {
      return failure(e, "plano/assinar");
    }
  }

  if (body.step === "cartao") {
    if (!rateLimit(`signup-card:${ip}`, 10, TEN_MIN)) return TOO_MANY;
    const parsed = cardStepSchema.safeParse(body);
    if (!parsed.success) return BAD_REQUEST;
    const sub = await getSubscriptionWithToken(parsed.data.subscriptionId, parsed.data.accessToken);
    if (!sub) return NOT_FOUND;
    try {
      const r = await payMonthly(sub.id, parsed.data.token);
      // PENDING com assinatura já criada no provedor = aguardando o banco (não adianta pagar de novo)
      const awaiting = r.status === "PENDING" ? !!(await prisma.subscription.findUnique({ where: { id: sub.id }, select: { mpPreapprovalId: true } }))?.mpPreapprovalId : false;
      return { status: 200, body: { status: r.status, message: r.message ?? null, awaiting } };
    } catch (e) {
      return failure(e, "plano/assinar");
    }
  }
  return BAD_REQUEST;
}

const invoiceSchema = z.object({
  invoiceId: z.string().min(1).max(64),
  accessToken: z.string().max(200).optional(),
  method: z.enum(["PIX", "CARD", "BOLETO"]),
  card: z
    .object({
      token: z.string().min(1).max(200),
      installments: z.number().int().min(1).max(24),
      paymentMethodId: z.string().min(1).max(40),
      issuerId: z.union([z.string(), z.number()]).optional().nullable().transform((v) => (v == null ? null : String(v))),
    })
    .optional(),
});

/** Paga uma fatura: vale o `accessToken` da assinatura OU a sessão da escola da mesma instituição. */
async function invoicePayImpl(raw: unknown, headers: Headers): Promise<ApiResult> {
  if (!rateLimit(`invoice-pay:${clientIp(headers)}`, 10, TEN_MIN)) return TOO_MANY;
  if (!paymentsConfigured()) return OFFLINE;
  const parsed = invoiceSchema.safeParse(raw);
  if (!parsed.success) return BAD_REQUEST;
  const { invoiceId, accessToken, method, card } = parsed.data;
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true, subscription: { select: { accessToken: true, institutionId: true } } } });
  if (!inv) return NOT_FOUND;
  let allowed = accessToken ? tokenMatches(inv.subscription.accessToken, accessToken) : false;
  if (!allowed) {
    const school = await getSchoolSession();
    allowed = !!school && school.institution.id === inv.subscription.institutionId;
  }
  if (!allowed) return NOT_FOUND;
  if (method === "CARD" && !card) return { status: 400, body: { error: "Preencha os dados do cartão." } };
  try {
    const r = await payInvoice(inv.id, method, card);
    return { status: 200, body: { status: r.status, paymentStatus: r.paymentStatus, message: r.message ?? null } };
  } catch (e) {
    return failure(e, "plano/fatura");
  }
}

/** Qualquer falha fora dos erros conhecidos (consulta ao banco, sessão…) vira a resposta genérica; só `e.message` é logado. */
export async function handleSignup(raw: unknown, headers: Headers): Promise<ApiResult> {
  try {
    return await signupImpl(raw, headers);
  } catch (e) {
    return failure(e, "plano/assinar");
  }
}

export async function handleInvoicePay(raw: unknown, headers: Headers): Promise<ApiResult> {
  try {
    return await invoicePayImpl(raw, headers);
  } catch (e) {
    return failure(e, "plano/fatura");
  }
}
