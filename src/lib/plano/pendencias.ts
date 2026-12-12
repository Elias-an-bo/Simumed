import { prisma } from "@/lib/db";
import { contractYearStart } from "@/lib/escola/queries";
import { addBusinessDays, addMonths, revisionsDue } from "./regras";

export type PendingCounts = {
  ticketsWithoutResponse: number;
  revisionsToSchedule: number;
  pastDue: number;
  invoicesWithoutNf: number;
  manualReview: number;
};

const FINAL = ["DONE", "CANCELED"] as const;
const DAY_MS = 86_400_000;

/** Chamados sem primeira resposta e já passados de 1 dia útil (mesmo horário do dia útil seguinte). */
export async function ticketsWithoutResponse(now: Date) {
  // 1 dia útil dura pelo menos 1 dia corrido: o filtro do banco só reduz o que a regra confere
  const candidates = await prisma.ticket.findMany({
    where: { firstResponseAt: null, status: { notIn: [...FINAL] }, createdAt: { lt: new Date(now.getTime() - DAY_MS) } },
    select: { id: true, number: true, createdAt: true },
  });
  return candidates.filter((t) => addBusinessDays(t.createdAt, 1).getTime() < now.getTime());
}

/**
 * Revisões preventivas esperadas e ainda não agendadas, por assinatura ACTIVE/PAST_DUE.
 * Contam as preventivas SCHEDULED, IN_REPAIR ou DONE do ano de contrato (a data é a do agendamento, ou da abertura).
 */
export async function revisionsPending(now: Date) {
  const subs = await prisma.subscription.findMany({
    where: { status: { in: ["ACTIVE", "PAST_DUE"] }, startedAt: { not: null } },
    select: { id: true, institutionId: true, startedAt: true, revisionsPerYear: true },
  });
  if (subs.length === 0) return [];
  const tickets = await prisma.ticket.findMany({
    where: { institutionId: { in: subs.map((s) => s.institutionId) }, type: "PREVENTIVE", status: { in: ["SCHEDULED", "IN_REPAIR", "DONE"] } },
    select: { institutionId: true, scheduledFor: true, createdAt: true },
  });
  const out: { subscriptionId: string; due: number }[] = [];
  for (const s of subs) {
    const start = contractYearStart(s.startedAt!, now);
    const end = addMonths(start, 12);
    const done = tickets.filter((t) => {
      const d = t.scheduledFor ?? t.createdAt;
      return t.institutionId === s.institutionId && d >= start && d < end;
    }).length;
    const due = revisionsDue({ startedAt: s.startedAt!, revisionsPerYear: s.revisionsPerYear }, done, now);
    if (due > 0) out.push({ subscriptionId: s.id, due });
  }
  return out;
}

/** Eventos "manual-review" ainda sem o evento de resolução (`resolved:<id>`). */
export async function unresolvedManualReviews() {
  const events = await prisma.subscriptionEvent.findMany({
    where: { type: "manual-review" },
    orderBy: { createdAt: "desc" },
    select: { id: true, message: true, createdAt: true, subscription: { select: { id: true, number: true, institution: { select: { name: true } } } } },
  });
  if (events.length === 0) return [];
  const resolved = await prisma.subscriptionEvent.findMany({
    where: { dedupeKey: { in: events.map((e) => `resolved:${e.id}`) } },
    select: { dedupeKey: true },
  });
  const done = new Set(resolved.map((r) => r.dedupeKey));
  return events.filter((e) => !done.has(`resolved:${e.id}`));
}

export async function getPendingCounts(now: Date): Promise<PendingCounts> {
  const [tickets, revisions, pastDueSubs, overdueInvoices, invoicesWithoutNf, manual] = await Promise.all([
    ticketsWithoutResponse(now),
    revisionsPending(now),
    prisma.subscription.count({ where: { status: "PAST_DUE" } }),
    prisma.invoice.count({ where: { status: "OPEN", dueAt: { lt: now }, subscription: { status: { in: ["ACTIVE", "PAST_DUE", "EXPIRED"] } } } }),
    prisma.invoice.count({ where: { status: "PAID", nfIssued: false } }),
    unresolvedManualReviews(),
  ]);
  return {
    ticketsWithoutResponse: tickets.length,
    revisionsToSchedule: revisions.reduce((sum, r) => sum + r.due, 0),
    pastDue: pastDueSubs + overdueInvoices,
    invoicesWithoutNf,
    manualReview: manual.length,
  };
}
