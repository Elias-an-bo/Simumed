import { prisma } from "@/lib/db";
import { addMonths, revisionsDue, yearSavingsCents } from "@/lib/plano/regras";

/** A assinatura mais recente que não seja PENDING, ou null. */
export function getCurrentSubscription(institutionId: string) {
  return prisma.subscription.findFirst({
    where: { institutionId, status: { not: "PENDING" } },
    orderBy: { createdAt: "desc" },
  });
}

/** Início do ano de contrato que contém `now`: recomeça a cada aniversário de `startedAt`. */
export function contractYearStart(startedAt: Date, now: Date): Date {
  let start = startedAt;
  for (let k = 1; addMonths(startedAt, 12 * k).getTime() <= now.getTime(); k++) start = addMonths(startedAt, 12 * k);
  return start;
}

/** Meia-noite (Brasília) do dia de `d`. Atendimentos são datados por dia (meio-dia em Brasília), não pela hora do contrato. */
function startOfDayBR(d: Date): Date {
  return new Date(`${d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })}T00:00:00-03:00`);
}

type Part = { fullCents: number; discountedCents: number };
const asParts = (json: unknown): Part[] =>
  Array.isArray(json)
    ? json.filter((p): p is Part => !!p && typeof p.fullCents === "number" && typeof p.discountedCents === "number")
    : [];

export async function getOverview(institutionId: string, now: Date) {
  const subscription = await getCurrentSubscription(institutionId);
  const [equipmentCount, openTickets] = await Promise.all([
    prisma.equipment.count({ where: { institutionId, archivedAt: null } }),
    prisma.ticket.count({ where: { institutionId, status: { notIn: ["DONE", "CANCELED"] } } }),
  ]);

  let savings = 0;
  let revisionsPending = 0;
  if (subscription?.startedAt) {
    const yearStart = contractYearStart(subscription.startedAt, now);
    const yearEnd = addMonths(yearStart, 12);
    const records = await prisma.serviceRecord.findMany({
      where: { equipment: { institutionId }, performedAt: { gte: startOfDayBR(yearStart), lt: startOfDayBR(yearEnd) } },
      select: { type: true, laborReferenceCents: true, parts: true },
    });
    savings = yearSavingsCents(records.map((r) => ({ laborReferenceCents: r.laborReferenceCents, parts: asParts(r.parts) })));
    const done = records.filter((r) => r.type === "PREVENTIVE").length;
    revisionsPending = revisionsDue({ startedAt: subscription.startedAt, revisionsPerYear: subscription.revisionsPerYear }, done, now);
  }
  // a próxima revisão é a preventiva já agendada (schedulePreventiveAction)
  const scheduled = await prisma.ticket.findFirst({
    where: { institutionId, type: "PREVENTIVE", status: "SCHEDULED", scheduledFor: { gte: now } },
    orderBy: { scheduledFor: "asc" },
    select: { scheduledFor: true },
  });
  const nextRevision = scheduled?.scheduledFor ?? null;

  return {
    subscription,
    nextRevision,
    revisionsPending,
    openTickets,
    yearSavingsCents: savings,
    equipmentCount,
    equipmentLimit: subscription?.equipmentLimit ?? 0,
  };
}

export function listEquipment(institutionId: string, opts: { archived?: boolean } = {}) {
  return prisma.equipment.findMany({
    where: { institutionId, archivedAt: opts.archived ? { not: null } : null },
    orderBy: { name: "asc" },
  });
}

/** null se o equipamento for de outra instituição. */
export function getEquipment(institutionId: string, id: string) {
  return prisma.equipment.findFirst({
    where: { id, institutionId },
    include: { records: { orderBy: { performedAt: "desc" } } },
  });
}

export function listTeam(institutionId: string) {
  return prisma.clientUser.findMany({
    where: { institutionId },
    orderBy: [{ removedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    select: { id: true, name: true, email: true, role: true, removedAt: true, lastLoginAt: true },
  });
}
