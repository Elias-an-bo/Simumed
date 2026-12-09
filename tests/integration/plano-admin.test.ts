import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { isValidCNPJ } from "@/lib/documents";
import { sessionSecret, signSession } from "@/lib/auth/token";

const provider = {
  cancelSubscription: vi.fn(async (_id: string) => {}),
  updateSubscriptionAmount: vi.fn(async (_id: string, _cents: number) => {}),
};
const mail = {
  welcome: vi.fn(async (..._a: unknown[]) => true),
  cancel: vi.fn(async (..._a: unknown[]) => true),
  updated: vi.fn(async (..._a: unknown[]) => true),
  revision: vi.fn(async (..._a: unknown[]) => true),
};
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/payments", () => ({ getPaymentProvider: () => provider, MP_CARD_STATUS_MESSAGE: {} }));
vi.mock("@/lib/plano/emails", () => ({
  sendWelcome: (...a: unknown[]) => mail.welcome(...a),
  sendCancellationConfirmed: (...a: unknown[]) => mail.cancel(...a),
  sendTicketUpdated: (...a: unknown[]) => mail.updated(...a),
  sendRevisionScheduled: (...a: unknown[]) => mail.revision(...a),
  sendTicketOpened: async () => true,
  sendTicketMessageToStore: async () => true,
  sendPaymentFailed: async () => true,
}));

// sessão real do painel: o cookie é lido de `cookies()` e verificado por requireAdmin
const cookie: { value: string | null } = { value: null };
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (cookie.value ? { value: cookie.value } : undefined),
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers(),
}));

import {
  addServiceRecordAction,
  adminCancelSubscriptionAction,
  changeTierAction,
  createInvoicedSubscriptionAction,
  markInvoicePaidAction,
  resolveManualReviewAction,
  savePlanTiersAction,
  scheduleTicketAction,
  schedulePreventiveAction,
  setTicketStatusAction,
  staffMessageAction,
  setInvoiceNfAction,
} from "@/lib/plano/admin-actions";
import { getPendingCounts } from "@/lib/plano/pendencias";
import { getEquipment, getOverview } from "@/lib/escola/queries";
import { getTicket } from "@/lib/escola/chamados";

const rnd = () => Math.random().toString(36).slice(2);
const DAY = 86_400_000;
const used: string[] = [];
function newCnpj() {
  for (;;) {
    const s = Array.from({ length: 14 }, () => randomInt(10)).join("");
    if (isValidCNPJ(s) && !used.includes(s)) {
      used.push(s);
      return s;
    }
  }
}
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

let adminId: string;
let tierA: string;
let tierB: string;
const institutions: string[] = [];

async function make(
  opts: {
    billing?: "MONTHLY_CARD" | "ANNUAL" | "INVOICED";
    status?: "PENDING" | "ACTIVE" | "PAST_DUE" | "CANCELED" | "EXPIRED";
    startedDaysAgo?: number;
    preapproval?: boolean;
  } = {},
) {
  const inst = await prisma.institution.create({
    data: { name: `Escola ${rnd()}`, legalName: "X LTDA", cnpj: newCnpj(), cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  institutions.push(inst.id);
  const owner = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Ana Dona", email: `o-${rnd()}@exemplo.com`, role: "OWNER" } });
  const member = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Beto Membro", email: `m-${rnd()}@exemplo.com`, role: "MEMBER" } });
  const billing = opts.billing ?? "MONTHLY_CARD";
  const status = opts.status ?? "ACTIVE";
  const sub = await prisma.subscription.create({
    data: {
      accessToken: rnd() + Date.now(), institutionId: inst.id, tierId: tierA, tierName: "Faixa A", priceCents: billing === "MONTHLY_CARD" ? 10000 : 100000,
      equipmentLimit: 5, revisionsPerYear: 2, partsDiscountPercent: 10, billing, status,
      mpPreapprovalId: opts.preapproval === false || billing !== "MONTHLY_CARD" ? null : `pre-${rnd()}`,
      graceDays: 30, minMonths: 6,
      startedAt: status === "PENDING" ? null : new Date(Date.now() - (opts.startedDaysAgo ?? 200) * DAY),
      currentPeriodEnd: status === "PENDING" ? null : new Date(Date.now() + 30 * DAY),
      termsVersion: "v1", termsAcceptedAt: new Date(), termsAcceptedById: owner.id,
    },
  });
  const equipment = await prisma.equipment.create({ data: { institutionId: inst.id, type: "SIMULATOR", name: "Simulador X", coveredSince: new Date() } });
  return { inst, owner, member, sub, equipment };
}

async function ticket(
  institutionId: string,
  o: { createdAt?: Date; type?: "CORRECTIVE" | "PREVENTIVE" | "QUESTION"; status?: "OPEN" | "ANALYZING" | "SCHEDULED" | "DONE" | "CANCELED"; firstResponseAt?: Date | null; openedById?: string | null; equipmentId?: string | null } = {},
) {
  return prisma.ticket.create({
    data: {
      institutionId, type: o.type ?? "CORRECTIVE", status: o.status ?? "OPEN", title: "Chamado de teste", description: "Descrição do problema",
      createdAt: o.createdAt, firstResponseAt: o.firstResponseAt ?? null, openedById: o.openedById ?? null, equipmentId: o.equipmentId ?? null,
      messages: { create: { author: "SCHOOL", authorName: "Ana Dona", body: "Descrição do problema" } },
    },
  });
}

const invoice = (subscriptionId: string, o: { status?: "OPEN" | "PAID" | "CANCELED"; dueAt?: Date; nfIssued?: boolean; amountCents?: number } = {}) =>
  prisma.invoice.create({
    data: {
      subscriptionId, amountCents: o.amountCents ?? 100000, periodStart: new Date(), periodEnd: new Date(Date.now() + 365 * DAY),
      dueAt: o.dueAt ?? new Date(Date.now() + 5 * DAY), status: o.status ?? "OPEN", nfIssued: o.nfIssued ?? false, ...(o.status === "PAID" ? { paidAt: new Date() } : {}),
    },
  });

beforeAll(async () => {
  const admin = await prisma.adminUser.create({ data: { email: `adm-${rnd()}@exemplo.com`, name: "Admin Teste", passwordHash: "x" } });
  adminId = admin.id;
  tierA = (await prisma.planTier.create({ data: { slug: `ta-${rnd()}`, name: "Faixa A", equipmentLimit: 5, monthlyCents: 10000, annualCents: 100000, partsDiscountPercent: 10, position: 98 } })).id;
  tierB = (await prisma.planTier.create({ data: { slug: `tb-${rnd()}`, name: "Faixa B", equipmentLimit: 2, monthlyCents: 25000, annualCents: 250000, partsDiscountPercent: 20, position: 99 } })).id;
});
beforeEach(async () => {
  vi.clearAllMocks();
  provider.cancelSubscription.mockImplementation(async () => {});
  provider.updateSubscriptionAmount.mockImplementation(async () => {});
  cookie.value = await signSession(adminId, sessionSecret(), undefined, 0);
});
afterAll(async () => {
  await prisma.subscription.deleteMany({ where: { institutionId: { in: institutions } } });
  await prisma.institution.deleteMany({ where: { OR: [{ id: { in: institutions } }, { cnpj: { in: used } }] } });
  await prisma.planTier.deleteMany({ where: { id: { in: [tierA, tierB] } } });
  await prisma.adminUser.delete({ where: { id: adminId } });
});

describe("pendências", () => {
  it("chamado sem resposta: 1 dia útil = mesmo horário do dia útil seguinte", async () => {
    const { inst } = await make();
    // sexta-feira 05/06/2026, 10h em Brasília
    await ticket(inst.id, { createdAt: new Date("2026-06-05T13:00:00Z") });
    const before = (await getPendingCounts(new Date("2026-06-05T14:00:00Z"))).ticketsWithoutResponse;
    const monday9 = (await getPendingCounts(new Date("2026-06-08T12:00:00Z"))).ticketsWithoutResponse; // 9h
    const monday11 = (await getPendingCounts(new Date("2026-06-08T14:00:00Z"))).ticketsWithoutResponse; // 11h
    expect(monday9).toBe(before);
    expect(monday11).toBe(before + 1);
  });

  it("chamado respondido ou encerrado não conta", async () => {
    const { inst } = await make();
    const now = new Date("2026-06-20T15:00:00Z");
    const base = (await getPendingCounts(now)).ticketsWithoutResponse;
    const old = new Date("2026-06-01T13:00:00Z");
    await ticket(inst.id, { createdAt: old, firstResponseAt: new Date("2026-06-01T15:00:00Z") });
    await ticket(inst.id, { createdAt: old, status: "DONE" });
    await ticket(inst.id, { createdAt: old, status: "CANCELED" });
    expect((await getPendingCounts(now)).ticketsWithoutResponse).toBe(base);
    await ticket(inst.id, { createdAt: old });
    expect((await getPendingCounts(now)).ticketsWithoutResponse).toBe(base + 1);
  });

  it("revisões a agendar: preventiva agendada ou feita desconta; aberta pela escola não", async () => {
    const x = await make({ startedDaysAgo: 200 });
    const now = new Date();
    const base = (await getPendingCounts(now)).revisionsToSchedule;
    // 200 dias de contrato: 2 revisões esperadas (a partir de 6 meses) — as demais assinaturas do banco entram na base
    await prisma.subscription.update({ where: { id: x.sub.id }, data: { status: "CANCELED" } });
    const without = (await getPendingCounts(now)).revisionsToSchedule;
    expect(base - without).toBe(2);
    await prisma.subscription.update({ where: { id: x.sub.id }, data: { status: "ACTIVE" } });
    await ticket(x.inst.id, { type: "PREVENTIVE", status: "OPEN" });
    expect((await getPendingCounts(now)).revisionsToSchedule).toBe(base);
    await ticket(x.inst.id, { type: "PREVENTIVE", status: "SCHEDULED" });
    expect((await getPendingCounts(now)).revisionsToSchedule).toBe(base - 1);
    await ticket(x.inst.id, { type: "PREVENTIVE", status: "DONE" });
    expect((await getPendingCounts(now)).revisionsToSchedule).toBe(base - 2);
  });

  it("em atraso: assinatura PAST_DUE e fatura aberta vencida (de assinatura não cancelada)", async () => {
    const now = new Date();
    const base = (await getPendingCounts(now)).pastDue;
    await make({ status: "PAST_DUE" });
    expect((await getPendingCounts(now)).pastDue).toBe(base + 1);
    const a = await make({ billing: "INVOICED" });
    await invoice(a.sub.id, { dueAt: new Date(Date.now() - 2 * DAY) });
    expect((await getPendingCounts(now)).pastDue).toBe(base + 2);
    await invoice(a.sub.id, { dueAt: new Date(Date.now() + 2 * DAY) }); // ainda no prazo
    const c = await make({ billing: "INVOICED", status: "CANCELED" });
    await invoice(c.sub.id, { dueAt: new Date(Date.now() - 2 * DAY) });
    expect((await getPendingCounts(now)).pastDue).toBe(base + 2);
  });

  it("faturas pagas sem nota fiscal; marcar a nota tira da lista", async () => {
    const now = new Date();
    const base = (await getPendingCounts(now)).invoicesWithoutNf;
    const x = await make({ billing: "INVOICED" });
    const inv = await invoice(x.sub.id, { status: "PAID" });
    await invoice(x.sub.id, { status: "OPEN" });
    await invoice(x.sub.id, { status: "PAID", nfIssued: true });
    expect((await getPendingCounts(now)).invoicesWithoutNf).toBe(base + 1);
    expect(await setInvoiceNfAction(inv.id, true)).toEqual({ ok: true });
    expect((await getPendingCounts(now)).invoicesWithoutNf).toBe(base);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).nfIssued).toBe(true);
    // explícito e idempotente: repetir (ou aba velha) não inverte
    expect(await setInvoiceNfAction(inv.id, true)).toEqual({ ok: true });
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).nfIssued).toBe(true);
    expect((await getPendingCounts(now)).invoicesWithoutNf).toBe(base);
    expect(await setInvoiceNfAction(inv.id, false)).toEqual({ ok: true });
    expect(await setInvoiceNfAction(inv.id, false)).toEqual({ ok: true });
    expect((await getPendingCounts(now)).invoicesWithoutNf).toBe(base + 1);
    const open = await invoice(x.sub.id);
    expect((await setInvoiceNfAction(open.id, true)).ok).toBe(false);
  });

  it("revisão manual no Mercado Pago: conta até ser marcada como resolvida (idempotente)", async () => {
    const x = await make();
    const now = new Date();
    const base = (await getPendingCounts(now)).manualReview;
    const ev = await prisma.subscriptionEvent.create({ data: { subscriptionId: x.sub.id, type: "manual-review", message: "Falha ao cancelar; revisar manualmente" } });
    expect((await getPendingCounts(now)).manualReview).toBe(base + 1);
    expect(await resolveManualReviewAction(ev.id)).toEqual({ ok: true });
    expect(await resolveManualReviewAction(ev.id)).toEqual({ ok: true });
    expect((await getPendingCounts(now)).manualReview).toBe(base);
    const notes = await prisma.subscriptionEvent.findMany({ where: { subscriptionId: x.sub.id, dedupeKey: `resolved:${ev.id}` } });
    expect(notes).toHaveLength(1);
    expect(notes[0].type).toBe("note");
    expect(notes[0].message).toBe("Revisão manual concluída");
  });
});

describe("chamados", () => {
  it("DONE → OPEN é recusado; concluir grava closedAt", async () => {
    const x = await make();
    const t = await ticket(x.inst.id, { status: "DONE" });
    const r = await setTicketStatusAction(t.number, "OPEN");
    expect(r.ok).toBe(false);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("DONE");

    const t2 = await ticket(x.inst.id);
    expect(await setTicketStatusAction(t2.number, "ANALYZING")).toEqual({ ok: true });
    expect(await setTicketStatusAction(t2.number, "DONE")).toEqual({ ok: true });
    const done = await prisma.ticket.findUniqueOrThrow({ where: { id: t2.id } });
    expect(done.status).toBe("DONE");
    expect(done.closedAt).not.toBeNull();
    expect(mail.updated).toHaveBeenCalledTimes(2);
    expect(mail.updated.mock.calls[1][0]).toBe(x.owner.email);
    expect(mail.updated.mock.calls[1][2]).toMatchObject({ statusLabel: "Concluído" });
    expect((await setTicketStatusAction(99999999, "DONE")).ok).toBe(false);
    expect((await setTicketStatusAction(t2.number, "INVALIDO" as never)).ok).toBe(false);
  });

  it("primeira resposta não interna grava firstResponseAt e avisa quem abriu; nota interna não", async () => {
    const x = await make();
    const t = await ticket(x.inst.id, { openedById: x.member.id });
    expect(await staffMessageAction(t.number, fd({ body: "Nota só da equipe", internal: "on" }))).toEqual({ ok: true });
    let cur = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(cur.firstResponseAt).toBeNull();
    expect(mail.updated).not.toHaveBeenCalled();

    expect(await staffMessageAction(t.number, fd({ body: "Podemos visitar na terça." }))).toEqual({ ok: true });
    cur = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(cur.firstResponseAt).not.toBeNull();
    expect(mail.updated).toHaveBeenCalledOnce();
    expect(mail.updated.mock.calls[0][0]).toBe(x.member.email);

    const first = cur.firstResponseAt;
    await staffMessageAction(t.number, fd({ body: "Segunda resposta" }));
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).firstResponseAt).toEqual(first);

    const msgs = await prisma.ticketMessage.findMany({ where: { ticketId: t.id, author: "STAFF" }, orderBy: { createdAt: "asc" } });
    expect(msgs.map((m) => [m.authorName, m.internal])).toEqual([["Equipe Simumed", true], ["Equipe Simumed", false], ["Equipe Simumed", false]]);

    // a escola não enxerga a nota interna
    const visible = await getTicket(x.inst.id, t.number);
    expect(visible!.messages.map((m) => m.body)).not.toContain("Nota só da equipe");
    expect(visible!.messages.map((m) => m.body)).toContain("Podemos visitar na terça.");
  });

  it("quem abriu saiu da instituição: o aviso vai para o responsável", async () => {
    const x = await make();
    const t = await ticket(x.inst.id, { openedById: x.member.id });
    await prisma.clientUser.update({ where: { id: x.member.id }, data: { removedAt: new Date() } });
    await staffMessageAction(t.number, fd({ body: "Olá" }));
    expect(mail.updated.mock.calls[0][0]).toBe(x.owner.email);
  });

  it("mensagem vazia ou grande demais é recusada", async () => {
    const x = await make();
    const t = await ticket(x.inst.id);
    expect((await staffMessageAction(t.number, fd({ body: "  " }))).ok).toBe(false);
    expect((await staffMessageAction(t.number, fd({ body: "x".repeat(4001) }))).ok).toBe(false);
  });

  it("agendar: SCHEDULED com data; preventiva avisa a escola", async () => {
    const x = await make();
    const corr = await ticket(x.inst.id, { type: "CORRECTIVE" });
    expect(await scheduleTicketAction(corr.number, "2027-03-10")).toEqual({ ok: true });
    const c = await prisma.ticket.findUniqueOrThrow({ where: { id: corr.id } });
    expect(c.status).toBe("SCHEDULED");
    expect(c.scheduledFor).not.toBeNull();
    expect(mail.revision).not.toHaveBeenCalled();

    const prev = await ticket(x.inst.id, { type: "PREVENTIVE" });
    expect(await scheduleTicketAction(prev.number, "2027-03-11")).toEqual({ ok: true });
    expect(mail.revision).toHaveBeenCalledOnce();
    expect((await scheduleTicketAction(prev.number, "não é data")).ok).toBe(false);
  });

  it("próxima revisão: cria preventiva SCHEDULED que a escola vê no início e não conta como sem resposta", async () => {
    const x = await make();
    const when = new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10);
    expect(await schedulePreventiveAction(x.sub.id, when)).toEqual({ ok: true });
    const t = await prisma.ticket.findFirstOrThrow({ where: { institutionId: x.inst.id, type: "PREVENTIVE" } });
    expect(t.status).toBe("SCHEDULED");
    expect(t.firstResponseAt).not.toBeNull();
    expect(mail.revision).toHaveBeenCalledOnce();
    const overview = await getOverview(x.inst.id, new Date());
    expect(overview.nextRevision).not.toBeNull();
    // só ACTIVE/PAST_DUE recebem revisão
    const c = await make({ status: "CANCELED" });
    expect((await schedulePreventiveAction(c.sub.id, when)).ok).toBe(false);
  });
});

describe("atendimentos", () => {
  it("peça com desconto maior que o valor cheio é recusada", async () => {
    const x = await make();
    const bad = JSON.stringify([{ description: "Sensor", fullCents: 10000, discountedCents: 12000 }]);
    const r = await addServiceRecordAction(x.equipment.id, null, fd({ type: "CORRECTIVE", performedAt: "2026-12-01", technician: "Téc", description: "Troca", laborReferenceCents: "15000", parts: bad }));
    expect(r.ok).toBe(false);
    for (const parts of [
      [{ description: "S", fullCents: -1, discountedCents: -1 }],
      [{ description: "S", fullCents: 10.5, discountedCents: 5 }],
      [{ description: "", fullCents: 100, discountedCents: 50 }],
    ]) {
      const r2 = await addServiceRecordAction(x.equipment.id, null, fd({ type: "CORRECTIVE", performedAt: "2026-12-01", technician: "Téc", description: "Troca", laborReferenceCents: "0", parts: JSON.stringify(parts) }));
      expect(r2.ok).toBe(false);
    }
    expect(await prisma.serviceRecord.count({ where: { equipmentId: x.equipment.id } })).toBe(0);
  });

  it("atendimento aparece no histórico do equipamento e na economia no ano", async () => {
    const x = await make();
    const t = await ticket(x.inst.id, { equipmentId: x.equipment.id });
    const today = new Date().toISOString().slice(0, 10);
    const parts = JSON.stringify([{ description: "Sensor", fullCents: 10000, discountedCents: 9000 }]);
    const r = await addServiceRecordAction(x.equipment.id, t.number, fd({ type: "CORRECTIVE", performedAt: today, technician: "Téc", description: "Troca do sensor", laborReferenceCents: "15000", parts }));
    expect(r).toEqual({ ok: true });
    const eq = await getEquipment(x.inst.id, x.equipment.id);
    expect(eq!.records).toHaveLength(1);
    expect(eq!.records[0].ticketId).toBe(t.id);
    expect((await getOverview(x.inst.id, new Date())).yearSavingsCents).toBe(15000 + 1000);
  });

  it("atendimento do mesmo dia da ativação entra na economia (data por dia, não pela hora do contrato)", async () => {
    const x = await make({ startedDaysAgo: 0 });
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const r = await addServiceRecordAction(x.equipment.id, null, fd({ type: "CORRECTIVE", performedAt: today, technician: "Téc", description: "Troca", laborReferenceCents: "20000", parts: "[]" }));
    expect(r).toEqual({ ok: true });
    expect((await getOverview(x.inst.id, new Date())).yearSavingsCents).toBe(20000);
  });

  it("chamado de outra instituição não se liga ao equipamento", async () => {
    const x = await make();
    const y = await make();
    const t = await ticket(y.inst.id);
    const r = await addServiceRecordAction(x.equipment.id, t.number, fd({ type: "PREVENTIVE", performedAt: "2026-12-01", technician: "Téc", description: "Revisão", laborReferenceCents: "0", parts: "[]" }));
    expect(r.ok).toBe(false);
    expect((await addServiceRecordAction("inexistente", null, fd({ type: "PREVENTIVE", performedAt: "2026-12-01", technician: "Téc", description: "Revisão", laborReferenceCents: "0", parts: "[]" }))).ok).toBe(false);
  });
});

describe("provedor de teste", () => {
  it("o fake registra a mudança de valor", async () => {
    const { FakePaymentProvider } = await import("@/lib/payments/fake");
    const fake = new FakePaymentProvider();
    await fake.updateSubscriptionAmount("pre-1", 25000);
    expect(fake.amountUpdates).toEqual([{ id: "pre-1", amountCents: 25000 }]);
  });
});

describe("busca e números fora do Int", () => {
  it("busca por CNPJ de 14 dígitos não derruba as listas; chamado com número gigante é não encontrado", async () => {
    const { default: SubscriptionsPage } = await import("@/app/admin/(painel)/assinaturas/page");
    const { default: TicketsPage } = await import("@/app/admin/(painel)/chamados/page");
    const { default: TicketDetail } = await import("@/app/admin/(painel)/chamados/[numero]/page");
    await expect(SubscriptionsPage({ searchParams: Promise.resolve({ q: "12345678000199" }) })).resolves.toBeTruthy();
    await expect(TicketsPage({ searchParams: Promise.resolve({ q: "12345678000199" }) })).resolves.toBeTruthy();
    await expect(TicketDetail({ params: Promise.resolve({ numero: "12345678000199" }) })).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_HTTP_ERROR_FALLBACK;404") });
    expect(await setTicketStatusAction(12345678000199 as number, "DONE")).toEqual({ ok: false, error: "Não encontrado." });
    expect((await staffMessageAction(99999999999, fd({ body: "oi" }))).ok).toBe(false);
  });
});

describe("assinatura faturada criada pelo painel", () => {
  const form = (over: Record<string, string> = {}) =>
    fd({
      tierId: tierA, name: "Escola Painel", legalName: "Escola Painel LTDA", cnpj: newCnpj(), cep: "01310-100", street: "Av. Paulista", streetNumber: "1000",
      district: "Bela Vista", city: "São Paulo", state: "SP", ownerName: "Maria Responsável", ownerEmail: `resp-${rnd()}@exemplo.com`, ownerPhone: "(11) 98765-4321",
      dueAt: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10), ...over,
    });

  it("nasce ACTIVE com fatura aberta do valor anual e manda boas-vindas", async () => {
    const f = form();
    const r = await createInvoicedSubscriptionAction(f);
    expect(r.ok).toBe(true);
    const id = (r as { id: string }).id;
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id }, include: { invoices: true, institution: true } });
    institutions.push(sub.institutionId);
    expect(sub.billing).toBe("INVOICED");
    expect(sub.status).toBe("ACTIVE");
    expect(sub.priceCents).toBe(100000);
    expect(sub.tierName).toBe("Faixa A");
    expect(sub.minTermEndsAt).toBeNull();
    expect(sub.graceEndsAt).not.toBeNull();
    expect(sub.invoices).toHaveLength(1);
    expect(sub.invoices[0].status).toBe("OPEN");
    expect(sub.invoices[0].amountCents).toBe(100000);
    expect(sub.invoices[0].dueAt.toISOString().slice(0, 10)).toBe(String(f.get("dueAt")));
    const owner = await prisma.clientUser.findFirstOrThrow({ where: { institutionId: sub.institutionId } });
    expect(owner.role).toBe("OWNER");
    expect(mail.welcome).toHaveBeenCalledOnce();
    expect(mail.welcome.mock.calls[0][0]).toBe(owner.email);
    expect(String(mail.welcome.mock.calls[0][3])).toContain("/area-da-escola/entrar/confirmar?t=");
  });

  it("CNPJ com plano vigente é recusado; e-mail de outra instituição também", async () => {
    const live = await make();
    const r1 = await createInvoicedSubscriptionAction(form({ cnpj: live.inst.cnpj }));
    expect(r1.ok).toBe(false);
    const other = await make({ status: "CANCELED" });
    const r2 = await createInvoicedSubscriptionAction(form({ ownerEmail: other.owner.email }));
    expect(r2.ok).toBe(false);
    expect(mail.welcome).not.toHaveBeenCalled();
  });

  it("CNPJ com assinatura PENDING: ela é substituída (cancelada, faturas e provedor)", async () => {
    const old = await make({ billing: "MONTHLY_CARD", status: "PENDING" });
    const inv = await invoice(old.sub.id);
    const r = await createInvoicedSubscriptionAction(form({ cnpj: old.inst.cnpj, ownerEmail: old.owner.email }));
    expect(r.ok).toBe(true);
    const was = await prisma.subscription.findUniqueOrThrow({ where: { id: old.sub.id } });
    expect(was.status).toBe("CANCELED");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("CANCELED");
    expect(provider.cancelSubscription).toHaveBeenCalledWith(old.sub.mpPreapprovalId);
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: (r as { id: string }).id } });
    expect([sub.status, sub.billing, sub.institutionId]).toEqual(["ACTIVE", "INVOICED", old.inst.id]);
  });

  it("dados inválidos são recusados sem criar nada", async () => {
    const cnpj = newCnpj();
    expect((await createInvoicedSubscriptionAction(form({ cnpj: "11111111111111" }))).ok).toBe(false);
    expect((await createInvoicedSubscriptionAction(form({ tierId: "nao-existe", cnpj }))).ok).toBe(false);
    expect((await createInvoicedSubscriptionAction(form({ dueAt: "ontem", cnpj }))).ok).toBe(false);
    expect(await prisma.institution.count({ where: { cnpj } })).toBe(0);
  });

  it("CNPJ de instituição sem plano vigente reaproveita a instituição e o responsável", async () => {
    const old = await make({ status: "CANCELED" });
    const r = await createInvoicedSubscriptionAction(form({ cnpj: old.inst.cnpj, ownerEmail: old.owner.email }));
    expect(r.ok).toBe(true);
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: (r as { id: string }).id } });
    expect(sub.institutionId).toBe(old.inst.id);
    expect(sub.termsAcceptedById).toBe(old.owner.id);
  });
});

describe("faturas", () => {
  it("marcar como paga tem o efeito do pagamento aprovado e é idempotente", async () => {
    const x = await make({ billing: "INVOICED", status: "EXPIRED" });
    const inv = await invoice(x.sub.id);
    expect(await markInvoicePaidAction(inv.id, "BOLETO")).toEqual({ ok: true });
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(paid.status).toBe("PAID");
    expect(paid.paidAt).not.toBeNull();
    expect(paid.method).toBe("BOLETO");
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } });
    expect(sub.status).toBe("ACTIVE");
    expect(sub.currentPeriodEnd!.getTime()).toBeGreaterThanOrEqual(inv.periodEnd.getTime());
    const paidAt = paid.paidAt;
    expect(await markInvoicePaidAction(inv.id, "PIX")).toEqual({ ok: true });
    const again = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(again.paidAt).toEqual(paidAt);
    expect(again.method).toBe("BOLETO");
  });

  it("fatura cancelada é recusada; método inválido também", async () => {
    const x = await make({ billing: "INVOICED" });
    const inv = await invoice(x.sub.id, { status: "CANCELED" });
    const r = await markInvoicePaidAction(inv.id, "PIX");
    expect(r.ok).toBe(false);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("CANCELED");
    const open = await invoice(x.sub.id);
    expect((await markInvoicePaidAction(open.id, "DINHEIRO" as never)).ok).toBe(false);
    expect((await markInvoicePaidAction("inexistente", "PIX")).ok).toBe(false);
  });
});

describe("cancelamento pelo painel", () => {
  it("mensal: cancela no provedor, fecha faturas abertas e avisa o responsável", async () => {
    const x = await make({ billing: "MONTHLY_CARD" });
    const open = await invoice(x.sub.id);
    const paid = await invoice(x.sub.id, { status: "PAID" });
    expect(await adminCancelSubscriptionAction(x.sub.id, "pedido do cliente por telefone")).toEqual({ ok: true });
    expect(provider.cancelSubscription).toHaveBeenCalledOnce();
    expect(provider.cancelSubscription).toHaveBeenCalledWith(x.sub.mpPreapprovalId);
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } });
    expect(s.status).toBe("CANCELED");
    expect(s.canceledAt).not.toBeNull();
    expect(s.cancelReason).toContain("pedido do cliente por telefone");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: open.id } })).status).toBe("CANCELED");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe("PAID");
    expect(mail.cancel).toHaveBeenCalledOnce();
    expect(mail.cancel.mock.calls[0][0]).toBe(x.owner.email);
  });

  it("falha no provedor: nada muda e o erro volta para o painel", async () => {
    const x = await make({ billing: "MONTHLY_CARD" });
    const open = await invoice(x.sub.id);
    provider.cancelSubscription.mockRejectedValueOnce(new Error("Mercado Pago 500"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await adminCancelSubscriptionAction(x.sub.id, "teste");
    expect(r.ok).toBe(false);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).status).toBe("ACTIVE");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: open.id } })).status).toBe("OPEN");
    expect(mail.cancel).not.toHaveBeenCalled();
    // sem trava presa: a nova tentativa funciona
    expect(await adminCancelSubscriptionAction(x.sub.id, "teste de novo")).toEqual({ ok: true });
    vi.restoreAllMocks();
  });

  it("anual ignora a permanência e não chama o provedor; PENDING cancela sem e-mail", async () => {
    const a = await make({ billing: "ANNUAL" });
    expect(await adminCancelSubscriptionAction(a.sub.id, "acordo")).toEqual({ ok: true });
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect(mail.cancel).toHaveBeenCalledOnce();

    vi.clearAllMocks();
    const p = await make({ billing: "MONTHLY_CARD", status: "PENDING", preapproval: false });
    expect(await adminCancelSubscriptionAction(p.sub.id, "desistiu")).toEqual({ ok: true });
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: p.sub.id } })).status).toBe("CANCELED");
    expect(mail.cancel).not.toHaveBeenCalled();
  });

  it("já cancelada é recusada; sem motivo é recusado", async () => {
    const x = await make({ status: "CANCELED" });
    expect((await adminCancelSubscriptionAction(x.sub.id, "x")).ok).toBe(false);
    const y = await make();
    expect((await adminCancelSubscriptionAction(y.sub.id, "  ")).ok).toBe(false);
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
  });
});

describe("troca de faixa", () => {
  it("mensal: atualiza o valor no provedor, o retrato da faixa e registra o evento; faturas ficam como estão", async () => {
    const x = await make({ billing: "MONTHLY_CARD" });
    const inv = await invoice(x.sub.id, { amountCents: 10000 });
    expect(await changeTierAction(x.sub.id, tierB)).toEqual({ ok: true });
    expect(provider.updateSubscriptionAmount).toHaveBeenCalledWith(x.sub.mpPreapprovalId, 25000);
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } });
    expect([s.tierId, s.tierName, s.priceCents, s.equipmentLimit, s.partsDiscountPercent]).toEqual([tierB, "Faixa B", 25000, 2, 20]);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).amountCents).toBe(10000);
    const ev = await prisma.subscriptionEvent.findMany({ where: { subscriptionId: x.sub.id, type: "tier" } });
    expect(ev.map((e) => e.message)).toEqual(["Faixa alterada de Faixa A para Faixa B"]);
  });

  it("falha no provedor: nada muda", async () => {
    const x = await make({ billing: "MONTHLY_CARD" });
    provider.updateSubscriptionAmount.mockRejectedValueOnce(new Error("Mercado Pago 500"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await changeTierAction(x.sub.id, tierB);
    expect(r.ok).toBe(false);
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } });
    expect([s.tierId, s.priceCents]).toEqual([tierA, 10000]);
    expect(await prisma.subscriptionEvent.count({ where: { subscriptionId: x.sub.id, type: "tier" } })).toBe(0);
    vi.restoreAllMocks();
  });

  it("conflito: devolve o valor ao provedor; se isso falhar, loga e cria revisão manual", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const x = await make({ billing: "MONTHLY_CARD" });
    // outra troca vence a corrida enquanto o provedor responde
    provider.updateSubscriptionAmount.mockImplementationOnce(async () => {
      await prisma.subscription.update({ where: { id: x.sub.id }, data: { tierId: tierB, tierName: "Faixa B", priceCents: 25000 } });
    });
    const r = await changeTierAction(x.sub.id, tierB);
    expect(r.ok).toBe(false);
    expect(provider.updateSubscriptionAmount).toHaveBeenCalledTimes(2);
    expect(provider.updateSubscriptionAmount).toHaveBeenLastCalledWith(x.sub.mpPreapprovalId, 25000);
    expect(await prisma.subscriptionEvent.count({ where: { subscriptionId: x.sub.id, type: "manual-review" } })).toBe(0);

    const y = await make({ billing: "MONTHLY_CARD" });
    provider.updateSubscriptionAmount
      .mockImplementationOnce(async () => {
        await prisma.subscription.update({ where: { id: y.sub.id }, data: { tierId: tierB, tierName: "Faixa B", priceCents: 25000 } });
      })
      .mockRejectedValueOnce(new Error("Mercado Pago 500"));
    expect((await changeTierAction(y.sub.id, tierB)).ok).toBe(false);
    const ev = await prisma.subscriptionEvent.findMany({ where: { subscriptionId: y.sub.id, type: "manual-review" } });
    expect(ev).toHaveLength(1);
    expect(ev[0].message).toMatch(/Mercado Pago/);
    expect((await getPendingCounts(new Date())).manualReview).toBeGreaterThan(0);
    vi.restoreAllMocks();
  });

  it("anual: usa o preço anual, sem provedor; mesma faixa, faixa inexistente e assinatura cancelada são recusadas", async () => {
    const x = await make({ billing: "ANNUAL" });
    expect(await changeTierAction(x.sub.id, tierB)).toEqual({ ok: true });
    expect(provider.updateSubscriptionAmount).not.toHaveBeenCalled();
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).priceCents).toBe(250000);
    expect((await changeTierAction(x.sub.id, tierB)).ok).toBe(false);
    expect((await changeTierAction(x.sub.id, "nao-existe")).ok).toBe(false);
    const c = await make({ status: "CANCELED" });
    expect((await changeTierAction(c.sub.id, tierB)).ok).toBe(false);
  });

  it("faixa abaixo do uso atual é permitida", async () => {
    const x = await make();
    await prisma.equipment.createMany({ data: Array.from({ length: 3 }, (_, i) => ({ institutionId: x.inst.id, type: "OTHER" as const, name: `E${i}`, coveredSince: new Date() })) });
    expect(await changeTierAction(x.sub.id, tierB)).toEqual({ ok: true }); // limite 2, 4 equipamentos ativos
  });
});

describe("faixas e acesso", () => {
  it("salvar faixas valida os valores", async () => {
    const f = (over: Record<string, string> = {}) =>
      fd({ ids: tierB, [`name_${tierB}`]: "Faixa B2", [`limit_${tierB}`]: "3", [`monthly_${tierB}`]: "300,00", [`annual_${tierB}`]: "3000,00", [`revisions_${tierB}`]: "3", [`discount_${tierB}`]: "25", [`position_${tierB}`]: "99", [`active_${tierB}`]: "on", ...over });
    expect(await savePlanTiersAction(f())).toEqual({ ok: true });
    const t = await prisma.planTier.findUniqueOrThrow({ where: { id: tierB } });
    expect([t.name, t.equipmentLimit, t.monthlyCents, t.annualCents, t.revisionsPerYear, t.partsDiscountPercent, t.active]).toEqual(["Faixa B2", 3, 30000, 300000, 3, 25, true]);
    expect((await savePlanTiersAction(f({ [`discount_${tierB}`]: "150" }))).ok).toBe(false);
    expect((await savePlanTiersAction(f({ [`limit_${tierB}`]: "0" }))).ok).toBe(false);
    expect((await savePlanTiersAction(f({ [`monthly_${tierB}`]: "abc" }))).ok).toBe(false);
    expect((await prisma.planTier.findUniqueOrThrow({ where: { id: tierB } })).equipmentLimit).toBe(3);
    // desmarcar "ativa" desativa
    const off = fd({ ids: tierB, [`name_${tierB}`]: "Faixa B2", [`limit_${tierB}`]: "3", [`monthly_${tierB}`]: "300,00", [`annual_${tierB}`]: "3000,00", [`revisions_${tierB}`]: "3", [`discount_${tierB}`]: "25", [`position_${tierB}`]: "99" });
    expect(await savePlanTiersAction(off)).toEqual({ ok: true });
    expect((await prisma.planTier.findUniqueOrThrow({ where: { id: tierB } })).active).toBe(false);
  });

  it("sem sessão do painel, nenhuma ação funciona", async () => {
    const x = await make({ billing: "INVOICED" });
    const inv = await invoice(x.sub.id);
    const t = await ticket(x.inst.id);
    const calls: (() => Promise<unknown>)[] = [
      () => adminCancelSubscriptionAction(x.sub.id, "x"),
      () => changeTierAction(x.sub.id, tierB),
      () => markInvoicePaidAction(inv.id, "PIX"),
      () => setInvoiceNfAction(inv.id, true),
      () => staffMessageAction(t.number, fd({ body: "oi" })),
      () => setTicketStatusAction(t.number, "DONE"),
      () => scheduleTicketAction(t.number, "2027-01-10"),
      () => schedulePreventiveAction(x.sub.id, "2027-01-10"),
      () => addServiceRecordAction(x.equipment.id, null, fd({})),
      () => savePlanTiersAction(fd({})),
      () => resolveManualReviewAction("x"),
      () => createInvoicedSubscriptionAction(fd({})),
    ];
    const school = await signSession(x.owner.id, sessionSecret(), undefined, 0, "escola");
    for (const token of [null, school, "lixo"]) {
      cookie.value = token;
      for (const call of calls) await expect(call()).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
    }
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect(provider.updateSubscriptionAmount).not.toHaveBeenCalled();
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).status).toBe("ACTIVE");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("OPEN");
  });
});
