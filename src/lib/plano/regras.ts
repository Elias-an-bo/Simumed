/**
 * Regras puras do plano de manutenção. Nenhuma função lê o relógio: `now` é sempre parâmetro.
 * Cálculos em UTC; datas mostradas à escola no horário de Brasília (formatDateBR).
 */
import type {
  Billing,
  ClientRole,
  SubscriptionStatus,
  TicketStatus,
} from "@/generated/prisma/client";

const DAY_MS = 86_400_000;

/** Soma meses; se o dia não existe no mês de destino (31/01 + 1), vai para o último dia dele. */
export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + n);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY_MS);
}

/** Soma dias úteis (pula sábado e domingo; feriados não entram). */
export function addBusinessDays(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  let left = n;
  while (left > 0) {
    r.setUTCDate(r.getUTCDate() + 1);
    const dow = r.getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return r;
}

export function activationDates(
  now: Date,
  s: { billing: Billing; graceDays: number; minMonths: number },
) {
  const monthly = s.billing === "MONTHLY_CARD";
  return {
    startedAt: now,
    currentPeriodStart: now,
    currentPeriodEnd: addMonths(now, monthly ? 1 : 12),
    graceEndsAt: addDays(now, s.graceDays),
    minTermEndsAt: monthly ? addMonths(now, s.minMonths) : (null as Date | null),
  };
}

export function coverage(sub: { status: SubscriptionStatus; graceEndsAt: Date | null }, now: Date) {
  const canOpenTickets = sub.status === "ACTIVE" || sub.status === "PAST_DUE";
  const correctiveCovered =
    canOpenTickets && (sub.graceEndsAt === null || now.getTime() >= sub.graceEndsAt.getTime());
  return { canOpenTickets, correctiveCovered };
}

/** Data para a escola, no horário de Brasília: 09/06/2027. */
export function formatDateBR(d: Date): string {
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short" });
}

export function canCancel(
  sub: { billing: Billing; status: SubscriptionStatus; minTermEndsAt: Date | null },
  role: ClientRole,
  now: Date,
): { ok: true } | { ok: false; reason: string } {
  if (role !== "OWNER") return { ok: false, reason: "Só o responsável da instituição pode cancelar o plano." };
  if (sub.status === "CANCELED" || sub.status === "EXPIRED") return { ok: false, reason: "Este plano já não está ativo." };
  if (sub.billing !== "MONTHLY_CARD") {
    return { ok: false, reason: "O plano anual vale pelo ano pago e não é cancelado pela área da escola." };
  }
  if (sub.minTermEndsAt && now.getTime() < sub.minTermEndsAt.getTime()) {
    return { ok: false, reason: `O cancelamento fica disponível a partir de ${formatDateBR(sub.minTermEndsAt)}, fim da permanência mínima.` };
  }
  return { ok: true };
}

/** Número inteiro positivo que cabe no Int do banco (nº de chamado/assinatura); null caso contrário (ex.: um CNPJ digitado na busca). */
export function dbInt(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 2_147_483_647 ? n : null;
}

export function equipmentLimitReached(activeCount: number, limit: number): boolean {
  return activeCount >= limit;
}

const FINAL: TicketStatus[] = ["DONE", "CANCELED"];
const ALL_TICKET_STATUSES: TicketStatus[] = ["OPEN", "ANALYZING", "WAITING_SCHOOL", "SCHEDULED", "IN_REPAIR", "DONE", "CANCELED"];

/** DONE e CANCELED são finais; os demais vão para qualquer outro status. */
export const TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = Object.fromEntries(
  ALL_TICKET_STATUSES.map((s) => [s, FINAL.includes(s) ? [] : ALL_TICKET_STATUSES.filter((t) => t !== s)]),
) as Record<TicketStatus, TicketStatus[]>;

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return TICKET_TRANSITIONS[from].includes(to);
}

/**
 * Próximo passo da renovação anual (rotina diária). Janelas, sobre o fim do período (E):
 *  - "create-invoice": sem fatura de renovação aberta, a partir de E - 30 dias (status ACTIVE ou PAST_DUE);
 *  - "remind": com fatura aberta, de E - 7 dias até E (exclusive);
 *  - "expire": só ANNUAL, depois de E + 15 dias, se ainda não estiver EXPIRED/CANCELED.
 * ANNUAL e INVOICED recebem fatura e lembrete; o faturado vencido fica com o dono, pelo painel.
 * MONTHLY_CARD é cobrado pelo Mercado Pago e sempre devolve null.
 */
export function annualRenewalStep(
  sub: { billing: Billing; status: SubscriptionStatus; currentPeriodEnd: Date | null },
  hasOpenRenewalInvoice: boolean,
  now: Date,
): "create-invoice" | "remind" | "expire" | null {
  if (sub.billing === "MONTHLY_CARD" || !sub.currentPeriodEnd) return null;
  const end = sub.currentPeriodEnd.getTime();
  const t = now.getTime();
  const live = sub.status === "ACTIVE" || sub.status === "PAST_DUE";
  if (sub.billing === "ANNUAL" && sub.status !== "EXPIRED" && sub.status !== "CANCELED" && t > end + 15 * DAY_MS) {
    return "expire";
  }
  if (hasOpenRenewalInvoice) {
    return live && t >= end - 7 * DAY_MS && t < end ? "remind" : null;
  }
  return live && t >= end - 30 * DAY_MS ? "create-invoice" : null;
}

export function nextSubscriptionStatus(
  current: SubscriptionStatus,
  ev: { kind: "preapproval"; status: string } | { kind: "charge"; approved: boolean },
): SubscriptionStatus {
  if (current === "CANCELED" || current === "EXPIRED") return current;
  if (ev.kind === "preapproval") {
    // "authorized" só ativa; o Mercado Pago mantém a assinatura authorized mesmo após cobrança recusada,
    // então PAST_DUE só sai por cobrança aprovada (ou cancelamento)
    if (ev.status === "authorized") return current === "PENDING" ? "ACTIVE" : current;
    // o SDK do Mercado Pago escreve "cancelled"; parte da documentação escreve "canceled"
    if (ev.status === "cancelled" || ev.status === "canceled") return "CANCELED";
    if (ev.status === "paused") return "PAST_DUE";
    return current;
  }
  if (ev.approved) return current === "PENDING" || current === "PAST_DUE" ? "ACTIVE" : current;
  return current === "ACTIVE" ? "PAST_DUE" : current;
}

/**
 * Revisões preventivas que já deveriam ter acontecido neste ano de contrato e ainda não foram feitas.
 * O ano de contrato recomeça a cada aniversário de `startedAt`. Esperado no ano: 0 antes de 30 dias,
 * 1 a partir de 30 dias, 2 a partir de 6 meses (limitado a revisionsPerYear).
 */
export function revisionsDue(
  sub: { startedAt: Date; revisionsPerYear: number },
  preventivesThisContractYear: number,
  now: Date,
): number {
  let yearStart = sub.startedAt;
  for (let k = 1; addMonths(sub.startedAt, 12 * k).getTime() <= now.getTime(); k++) {
    yearStart = addMonths(sub.startedAt, 12 * k);
  }
  const t = now.getTime();
  let expected = 0;
  if (t >= addDays(yearStart, 30).getTime()) expected = 1;
  if (t >= addMonths(yearStart, 6).getTime()) expected = 2;
  expected = Math.min(expected, sub.revisionsPerYear);
  return Math.max(0, expected - preventivesThisContractYear);
}

export function yearSavingsCents(
  records: { laborReferenceCents: number; parts: { fullCents: number; discountedCents: number }[] }[],
): number {
  return records.reduce(
    (sum, r) => sum + r.laborReferenceCents + r.parts.reduce((p, x) => p + (x.fullCents - x.discountedCents), 0),
    0,
  );
}
