"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type TicketStatus } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createLoginToken, loginLinkUrl } from "@/lib/escola/login-token";
import { fmtDate } from "@/lib/escola/format";
import { type ActionResult, NOT_FOUND, fail } from "@/lib/escola/guard";
import { parseBRLToCents } from "@/lib/money";
import { getPaymentProvider } from "@/lib/payments";
import type { PaymentMethodValue } from "@/lib/payments/types";
import { getSettings } from "@/lib/settings";
import { slugify } from "@/lib/text";
import { cancelReplacedAtProvider, isUniqueViolation, replacePendingSubscriptions, resolveInstitutionAndOwner } from "./assinar";
import { cancelSubscriptionCore } from "./cancelar";
import { sendRevisionScheduled, sendTicketUpdated, sendWelcome } from "./emails";
import { SignupError } from "./erros";
import { markInvoicePaid } from "./faturas";
import { TICKET_STATUS_LABEL } from "./labels";
import { activationDates, addMonths, canTransition, dbInt } from "./regras";
import { signupSchema } from "./schema";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const ok = { ok: true } as const;
const DAY_MS = 86_400_000;
const STAFF_NAME = "Equipe Simumed";
const TICKET_FINAL: TicketStatus[] = ["DONE", "CANCELED"];

const refresh = () => revalidatePath("/admin", "layout");

/** "2027-03-10" → meio-dia em Brasília desse dia (o Brasil não tem horário de verão desde 2019). null se inválida. */
function parseDay(value: unknown): Date | null {
  const s = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00-03:00`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}

/** Responsável da assinatura: quem aceitou o termo, se ainda é da instituição; senão o primeiro dono ativo. */
async function subscriptionOwner(sub: { institutionId: string; termsAcceptedById: string | null }) {
  const accepted = sub.termsAcceptedById
    ? await prisma.clientUser.findFirst({ where: { id: sub.termsAcceptedById, institutionId: sub.institutionId, removedAt: null } })
    : null;
  return accepted ?? prisma.clientUser.findFirst({ where: { institutionId: sub.institutionId, role: "OWNER", removedAt: null }, orderBy: { createdAt: "asc" } });
}

/** Quem abriu o chamado, se ainda é da instituição; senão o responsável. */
async function ticketRecipient(t: { institutionId: string; openedById: string | null }) {
  const opener = t.openedById ? await prisma.clientUser.findFirst({ where: { id: t.openedById, institutionId: t.institutionId, removedAt: null } }) : null;
  return opener ?? prisma.clientUser.findFirst({ where: { institutionId: t.institutionId, role: "OWNER", removedAt: null }, orderBy: { createdAt: "asc" } });
}

const ticketByNumber = (n: unknown) => {
  const number = dbInt(n);
  return number === null ? Promise.resolve(null) : prisma.ticket.findUnique({ where: { number } });
};

// ---------- assinaturas ----------

export async function createInvoicedSubscriptionAction(fd: FormData): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  await requireAdmin();
  const institution = signupSchema.shape.institution.safeParse({
    name: str(fd, "name"), legalName: str(fd, "legalName"), cnpj: str(fd, "cnpj"), cep: str(fd, "cep"), street: str(fd, "street"),
    streetNumber: str(fd, "streetNumber"), complement: str(fd, "complement"), district: str(fd, "district"), city: str(fd, "city"), state: str(fd, "state"),
  });
  if (!institution.success) return fail(institution.error.issues[0].message);
  const owner = signupSchema.shape.owner.safeParse({ name: str(fd, "ownerName"), email: str(fd, "ownerEmail"), phone: str(fd, "ownerPhone") });
  if (!owner.success) return fail(owner.error.issues[0].message);

  const tier = await prisma.planTier.findUnique({ where: { id: str(fd, "tierId") } });
  if (!tier) return fail("Escolha a faixa do plano.");
  const dueAt = str(fd, "dueAt") ? parseDay(str(fd, "dueAt")) : parseDay(new Date(Date.now() + 30 * DAY_MS).toISOString().slice(0, 10));
  if (!dueAt) return fail("Informe um vencimento válido.");

  const settings = await getSettings();
  const run = () =>
    prisma.$transaction(async (tx) => {
      const now = new Date();
      // mesmas regras do cadastro pelo site: ACTIVE/PAST_DUE recusa; PENDING é substituída
      const { user } = await resolveInstitutionAndOwner(tx, institution.data, owner.data, ["ACTIVE", "PAST_DUE"]);
      const replaced = await replacePendingSubscriptions(tx, user.institutionId, now);
      const dates = activationDates(now, { billing: "INVOICED", graceDays: settings.planGraceDays, minMonths: settings.planMinMonths });
      const sub = await tx.subscription.create({
        data: {
          accessToken: randomBytes(24).toString("hex"),
          institutionId: user.institutionId,
          tierId: tier.id,
          tierName: tier.name,
          priceCents: tier.annualCents,
          equipmentLimit: tier.equipmentLimit,
          revisionsPerYear: tier.revisionsPerYear,
          partsDiscountPercent: tier.partsDiscountPercent,
          billing: "INVOICED",
          status: "ACTIVE",
          ...dates,
          graceDays: settings.planGraceDays,
          minMonths: settings.planMinMonths,
          termsVersion: settings.planTermsVersion,
          termsAcceptedAt: now,
          termsAcceptedById: user.id,
          events: { create: [{ type: "created", message: "Assinatura faturada criada pelo painel" }, { type: "status", message: "Plano ativado" }] },
          invoices: { create: { amountCents: tier.annualCents, periodStart: now, periodEnd: addMonths(now, 12), dueAt } },
        },
      });
      return { sub, user, now, replaced };
    });

  let out;
  try {
    try {
      out = await run();
    } catch (e) {
      // dois cadastros simultâneos do mesmo CNPJ/e-mail: o perdedor repete e reaproveita o que o outro criou
      if (!isUniqueViolation(e)) throw e;
      out = await run();
    }
  } catch (e) {
    if (e instanceof SignupError) return fail(e.message);
    throw e;
  }

  await cancelReplacedAtProvider(out.replaced);
  try {
    const token = await createLoginToken(out.user.id, out.now);
    await sendWelcome(out.user.email, out.user.name, out.sub.tierName, loginLinkUrl(token));
  } catch (e) {
    console.error("[painel] falha ao enviar boas-vindas:", e instanceof Error ? e.message : "erro");
  }
  refresh();
  return { ok: true, id: out.sub.id };
}

export async function changeTierAction(subscriptionId: string, tierId: string): Promise<ActionResult> {
  await requireAdmin();
  const [sub, tier] = await Promise.all([
    prisma.subscription.findUnique({ where: { id: String(subscriptionId) } }),
    prisma.planTier.findUnique({ where: { id: String(tierId) } }),
  ]);
  if (!sub || !tier) return fail(NOT_FOUND);
  if (sub.status !== "ACTIVE" && sub.status !== "PAST_DUE") return fail("A faixa só muda em plano ativo ou em atraso.");
  if (sub.tierId === tier.id) return fail("Esta já é a faixa da assinatura.");
  const priceCents = sub.billing === "MONTHLY_CARD" ? tier.monthlyCents : tier.annualCents;

  // no mensal, o provedor muda primeiro: se falhar, nada muda aqui
  const atProvider = sub.billing === "MONTHLY_CARD" && sub.mpPreapprovalId;
  if (atProvider) {
    try {
      await getPaymentProvider().updateSubscriptionAmount(sub.mpPreapprovalId!, priceCents);
    } catch (e) {
      console.error("[painel] erro ao mudar o valor no provedor:", e instanceof Error ? e.message : "falha");
      return fail("Não conseguimos atualizar o valor no Mercado Pago. Nada foi alterado; tente de novo em instantes.");
    }
  }

  // só grava se ninguém mudou a faixa nesse meio tempo
  const { count } = await prisma.subscription.updateMany({
    where: { id: sub.id, tierId: sub.tierId, status: { in: ["ACTIVE", "PAST_DUE"] } },
    data: { tierId: tier.id, tierName: tier.name, priceCents, equipmentLimit: tier.equipmentLimit, revisionsPerYear: tier.revisionsPerYear, partsDiscountPercent: tier.partsDiscountPercent },
  });
  if (count !== 1) {
    if (atProvider) {
      // devolve ao provedor o valor que vale no banco
      const cur = await prisma.subscription.findUnique({ where: { id: sub.id }, select: { priceCents: true, status: true } });
      if (cur && (cur.status === "ACTIVE" || cur.status === "PAST_DUE")) {
        try {
          await getPaymentProvider().updateSubscriptionAmount(sub.mpPreapprovalId!, cur.priceCents);
        } catch (e) {
          console.error("[painel] falha ao devolver o valor da assinatura no provedor:", e instanceof Error ? e.message : "falha");
          await prisma.subscriptionEvent.create({
            data: { subscriptionId: sub.id, type: "manual-review", message: `Troca de faixa em conflito: o valor no Mercado Pago pode estar errado (deveria ser ${(cur.priceCents / 100).toFixed(2).replace(".", ",")}); revisar manualmente para evitar cobrança indevida` },
          });
        }
      }
    }
    return fail("A assinatura mudou enquanto você alterava a faixa. Recarregue e confira.");
  }
  await prisma.subscriptionEvent.create({ data: { subscriptionId: sub.id, type: "tier", message: `Faixa alterada de ${sub.tierName} para ${tier.name}` } });
  refresh();
  return ok;
}

export async function adminCancelSubscriptionAction(subscriptionId: string, reason: string): Promise<ActionResult> {
  await requireAdmin();
  const why = String(reason ?? "").trim();
  if (why.length < 3 || why.length > 500) return fail("Informe o motivo do cancelamento (até 500 caracteres).");
  const sub = await prisma.subscription.findUnique({ where: { id: String(subscriptionId) } });
  if (!sub) return fail(NOT_FOUND);
  if (sub.status === "CANCELED") return fail("Esta assinatura já está cancelada.");

  const owner = sub.status === "PENDING" ? null : await subscriptionOwner(sub);
  const r = await cancelSubscriptionCore(sub, {
    lockMessage: `Cancelamento pelo painel: ${why}`,
    reason: `cancelada pelo painel: ${why}`,
    fromStatuses: ["PENDING", "ACTIVE", "PAST_DUE", "EXPIRED"],
    failMessage: "Não conseguimos cancelar no Mercado Pago. Nada foi alterado; tente de novo em instantes.",
    notify: owner ? { email: owner.email, name: owner.name } : null,
    cancelOpenInvoices: true,
  });
  if (!r.ok) return fail(r.error);
  refresh();
  return ok;
}

// ---------- faturas ----------

export async function markInvoicePaidAction(invoiceId: string, method: PaymentMethodValue): Promise<ActionResult> {
  await requireAdmin();
  const r = await markInvoicePaid(String(invoiceId), method);
  if (r.ok) refresh();
  return r;
}

/** Define se a nota fiscal foi emitida (valor explícito: repetir ou usar uma aba velha não inverte nada). */
export async function setInvoiceNfAction(invoiceId: string, issued: boolean): Promise<ActionResult> {
  await requireAdmin();
  const { count } = await prisma.invoice.updateMany({ where: { id: String(invoiceId), status: "PAID" }, data: { nfIssued: issued === true } });
  if (count !== 1) return fail("Só faturas pagas têm nota fiscal.");
  refresh();
  return ok;
}

export async function resolveManualReviewAction(eventId: string): Promise<ActionResult> {
  await requireAdmin();
  const ev = await prisma.subscriptionEvent.findFirst({ where: { id: String(eventId), type: "manual-review" } });
  if (!ev) return fail(NOT_FOUND);
  await prisma.subscriptionEvent
    .create({ data: { subscriptionId: ev.subscriptionId, type: "note", message: "Revisão manual concluída", dedupeKey: `resolved:${ev.id}` } })
    .catch((e) => {
      if (!isUniqueViolation(e)) throw e; // já resolvido
    });
  refresh();
  return ok;
}

// ---------- chamados ----------

export async function staffMessageAction(ticketNumber: number, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const body = str(fd, "body");
  if (body.length === 0) return fail("Escreva a mensagem.");
  if (body.length > 4000) return fail("A mensagem pode ter até 4000 caracteres.");
  const internal = ["on", "true", "1"].includes(str(fd, "internal"));
  const ticket = await ticketByNumber(ticketNumber);
  if (!ticket) return fail(NOT_FOUND);

  await prisma.$transaction(async (tx) => {
    await tx.ticketMessage.create({ data: { ticketId: ticket.id, author: "STAFF", authorName: STAFF_NAME, body, internal } });
    // a primeira resposta que a escola vê encerra o prazo de resposta
    if (!internal) await tx.ticket.updateMany({ where: { id: ticket.id, firstResponseAt: null }, data: { firstResponseAt: new Date() } });
  });

  if (!internal) {
    try {
      const to = await ticketRecipient(ticket);
      if (to) await sendTicketUpdated(to.email, to.name, { number: ticket.number, title: ticket.title, statusLabel: TICKET_STATUS_LABEL[ticket.status], message: body });
    } catch (e) {
      console.error("[painel] e-mail de resposta falhou:", e instanceof Error ? e.message : "falha");
    }
  }
  refresh();
  return ok;
}

export async function setTicketStatusAction(ticketNumber: number, status: TicketStatus): Promise<ActionResult> {
  await requireAdmin();
  if (!(status in TICKET_STATUS_LABEL)) return fail("Situação inválida.");
  const ticket = await ticketByNumber(ticketNumber);
  if (!ticket) return fail(NOT_FOUND);
  if (!canTransition(ticket.status, status)) return fail("Mudança de situação não permitida.");
  const { count } = await prisma.ticket.updateMany({
    where: { id: ticket.id, status: ticket.status },
    data: { status, ...(status === "DONE" ? { closedAt: new Date() } : {}) },
  });
  if (count !== 1) return fail("O chamado mudou enquanto você alterava. Recarregue e confira.");
  try {
    const to = await ticketRecipient(ticket);
    if (to) await sendTicketUpdated(to.email, to.name, { number: ticket.number, title: ticket.title, statusLabel: TICKET_STATUS_LABEL[status] });
  } catch (e) {
    console.error("[painel] e-mail de mudança de situação falhou:", e instanceof Error ? e.message : "falha");
  }
  refresh();
  return ok;
}

export async function scheduleTicketAction(ticketNumber: number, date: string): Promise<ActionResult> {
  await requireAdmin();
  const when = parseDay(date);
  if (!when) return fail("Informe uma data válida.");
  const ticket = await ticketByNumber(ticketNumber);
  if (!ticket) return fail(NOT_FOUND);
  if (TICKET_FINAL.includes(ticket.status)) return fail("Chamado encerrado não pode ser agendado.");
  const { count } = await prisma.ticket.updateMany({
    where: { id: ticket.id, status: { notIn: TICKET_FINAL } },
    data: { status: "SCHEDULED", scheduledFor: when },
  });
  if (count !== 1) return fail("O chamado mudou enquanto você alterava. Recarregue e confira.");
  if (ticket.type === "PREVENTIVE") {
    try {
      const to = await ticketRecipient(ticket);
      if (to) await sendRevisionScheduled(to.email, to.name, { number: ticket.number, scheduledFor: when });
    } catch (e) {
      console.error("[painel] e-mail de agendamento falhou:", e instanceof Error ? e.message : "falha");
    }
  }
  refresh();
  return ok;
}

/** Agenda a próxima revisão preventiva da instituição: cria o chamado já SCHEDULED (é o que a escola vê no início). */
export async function schedulePreventiveAction(subscriptionId: string, date: string): Promise<ActionResult> {
  await requireAdmin();
  const when = parseDay(date);
  if (!when) return fail("Informe uma data válida.");
  const sub = await prisma.subscription.findUnique({ where: { id: String(subscriptionId) } });
  if (!sub) return fail(NOT_FOUND);
  if (sub.status !== "ACTIVE" && sub.status !== "PAST_DUE") return fail("Só planos ativos ou em atraso têm revisão.");
  const ticket = await prisma.ticket.create({
    data: {
      institutionId: sub.institutionId,
      type: "PREVENTIVE",
      status: "SCHEDULED",
      title: "Revisão preventiva",
      description: "Revisão preventiva agendada pela Simumed.",
      scheduledFor: when,
      firstResponseAt: new Date(),
      messages: { create: { author: "STAFF", authorName: STAFF_NAME, body: `Revisão preventiva agendada para ${fmtDate(when)}.` } },
    },
  });
  try {
    const to = await subscriptionOwner(sub);
    if (to) await sendRevisionScheduled(to.email, to.name, { number: ticket.number, scheduledFor: when });
  } catch (e) {
    console.error("[painel] e-mail de agendamento falhou:", e instanceof Error ? e.message : "falha");
  }
  refresh();
  return ok;
}

// ---------- atendimentos ----------

const partSchema = z
  .object({
    description: z.string().trim().min(1, "Descreva cada peça.").max(200),
    fullCents: z.number().int("Valores das peças em centavos inteiros.").min(0, "Valores das peças não podem ser negativos."),
    discountedCents: z.number().int("Valores das peças em centavos inteiros.").min(0, "Valores das peças não podem ser negativos."),
  })
  .refine((p) => p.discountedCents <= p.fullCents, "O valor com desconto não pode passar do valor cheio.");

export async function addServiceRecordAction(equipmentId: string, ticketNumber: number | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const type = str(fd, "type");
  if (type !== "PREVENTIVE" && type !== "CORRECTIVE") return fail("Escolha o tipo do atendimento.");
  const performedAt = parseDay(str(fd, "performedAt"));
  if (!performedAt) return fail("Informe a data do atendimento.");
  const technician = str(fd, "technician");
  const description = str(fd, "description");
  if (technician.length < 2 || technician.length > 120) return fail("Informe o técnico.");
  if (description.length < 3 || description.length > 4000) return fail("Descreva o atendimento (até 4000 caracteres).");
  const labor = str(fd, "laborReferenceCents");
  const laborReferenceCents = /^\d{1,9}$/.test(labor) ? Number(labor) : NaN;
  if (!Number.isInteger(laborReferenceCents)) return fail("Informe o valor de referência da mão de obra.");

  let rawParts: unknown;
  try {
    rawParts = JSON.parse(str(fd, "parts") || "[]");
  } catch {
    return fail("Peças inválidas.");
  }
  const parts = z.array(partSchema).max(30, "No máximo 30 peças.").safeParse(rawParts);
  if (!parts.success) return fail(parts.error.issues[0].message);

  const equipment = await prisma.equipment.findUnique({ where: { id: String(equipmentId) }, select: { id: true, institutionId: true } });
  if (!equipment) return fail(NOT_FOUND);
  let ticketId: string | null = null;
  if (ticketNumber !== null && ticketNumber !== undefined) {
    const ticket = await ticketByNumber(ticketNumber);
    if (!ticket || ticket.institutionId !== equipment.institutionId) return fail(NOT_FOUND);
    ticketId = ticket.id;
  }
  await prisma.serviceRecord.create({
    data: { equipmentId: equipment.id, ticketId, type, performedAt, technician, description, parts: parts.data, laborReferenceCents },
  });
  refresh();
  return ok;
}

// ---------- faixas ----------

const tierSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da faixa.").max(60),
  equipmentLimit: z.number().int().min(1, "O limite de equipamentos precisa ser de pelo menos 1.").max(10000),
  monthlyCents: z.number().int().min(1, "Informe o valor mensal.").max(100_000_000),
  annualCents: z.number().int().min(1, "Informe o valor anual.").max(1_000_000_000),
  revisionsPerYear: z.number().int("Revisões por ano inválidas.").min(0, "Revisões por ano inválidas.").max(12, "Revisões por ano inválidas."),
  partsDiscountPercent: z.number().int("Desconto em peças inválido.").min(0, "O desconto em peças vai de 0 a 100%.").max(100, "O desconto em peças vai de 0 a 100%."),
  position: z.number().int().min(0).max(999),
  active: z.boolean(),
});

/** Lê os campos de uma faixa; `p` monta o nome do campo (por id ou "new_"). Números inválidos viram NaN e a validação recusa. */
const readTier = (fd: FormData, p: (k: string) => string) => {
  const int = (k: string) => (/^\d{1,6}$/.test(str(fd, p(k))) ? Number(str(fd, p(k))) : NaN);
  return tierSchema.safeParse({
    name: str(fd, p("name")),
    equipmentLimit: int("limit"),
    monthlyCents: parseBRLToCents(str(fd, p("monthly"))),
    annualCents: parseBRLToCents(str(fd, p("annual"))),
    revisionsPerYear: int("revisions"),
    partsDiscountPercent: int("discount"),
    position: int("position"),
    active: ["on", "true", "1"].includes(str(fd, p("active"))),
  });
};

/**
 * Edita as faixas (`ids` + campos `name_<id>`, `limit_<id>`, `monthly_<id>`...). Uma faixa nova vem nos campos `new_*`
 * (só criada se `new_name` estiver preenchido). Faixas já contratadas não mudam: a assinatura guarda o retrato.
 */
export async function savePlanTiersAction(fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  const existing = await prisma.planTier.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const updates: { id: string; data: z.output<typeof tierSchema> }[] = [];
  for (const { id } of existing) {
    const r = readTier(fd, (k) => `${k}_${id}`);
    if (!r.success) return fail(r.error.issues[0].message);
    updates.push({ id, data: r.data });
  }
  let created: z.output<typeof tierSchema> | null = null;
  if (str(fd, "new_name")) {
    const r = readTier(fd, (k) => `new_${k}`);
    if (!r.success) return fail(r.error.issues[0].message);
    created = r.data;
  }
  const slug = created ? slugify(created.name) : "";
  if (created && (!slug || (await prisma.planTier.findUnique({ where: { slug } })))) return fail("Já existe uma faixa com esse nome.");

  await prisma.$transaction([
    ...updates.map((u) => prisma.planTier.update({ where: { id: u.id }, data: u.data })),
    ...(created ? [prisma.planTier.create({ data: { ...created, slug } })] : []),
  ]);
  revalidatePath("/", "layout");
  return ok;
}
