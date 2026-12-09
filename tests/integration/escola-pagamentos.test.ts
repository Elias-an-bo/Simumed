import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";

const provider = {
  cancelSubscription: vi.fn(async (_id: string) => {
    await new Promise((r) => setTimeout(r, 50));
  }),
  updateSubscriptionCard: vi.fn(async (_id: string, _token: string) => {}),
};
const sendCancel = vi.fn(async (..._a: unknown[]) => true);
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/payments", () => ({ getPaymentProvider: () => provider, MP_CARD_STATUS_MESSAGE: {} }));
vi.mock("@/lib/plano/emails", () => ({ sendCancellationConfirmed: (...a: unknown[]) => sendCancel(...a) }));

type Sess = { user: { id: string; name: string; email: string; role: "OWNER" | "MEMBER" }; institution: { id: string; name: string } };
const current: { value: Sess | null } = { value: null };
vi.mock("@/lib/escola/session", () => ({
  requireSchool: async () => {
    if (!current.value) throw new Error("sem sessão");
    return current.value;
  },
  getSchoolSession: async () => current.value,
}));

import { cancelSubscriptionAction, updateCardAction } from "@/lib/escola/pagamentos-actions";
import { listInvoices } from "@/lib/escola/pagamentos";
import { handleInvoicePay } from "@/lib/plano/actions";

const rnd = () => Math.random().toString(36).slice(2);
const cnpj = () => Array.from({ length: 14 }, () => randomInt(10)).join("");
const DAY = 86_400_000;

let tierId: string;
const created: string[] = [];

async function make(opts: { billing?: "MONTHLY_CARD" | "ANNUAL"; minTermEndsAt?: Date | null; status?: "ACTIVE" | "PAST_DUE" | "CANCELED" } = {}) {
  const inst = await prisma.institution.create({
    data: { name: `Escola ${rnd()}`, legalName: "X LTDA", cnpj: cnpj(), cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  created.push(inst.id);
  const owner = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Ana Dona", email: `o-${rnd()}@exemplo.com`, role: "OWNER" } });
  const member = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Membro Um", email: `m-${rnd()}@exemplo.com`, role: "MEMBER" } });
  const sub = await prisma.subscription.create({
    data: {
      accessToken: rnd() + Date.now(), institutionId: inst.id, tierId, tierName: "T", priceCents: 1000, equipmentLimit: 5, revisionsPerYear: 2,
      partsDiscountPercent: 5, billing: opts.billing ?? "MONTHLY_CARD", status: opts.status ?? "ACTIVE", mpPreapprovalId: `pre-${rnd()}`,
      graceDays: 30, minMonths: 6, startedAt: new Date(Date.now() - 200 * DAY),
      minTermEndsAt: opts.minTermEndsAt === undefined ? new Date(Date.now() - DAY) : opts.minTermEndsAt,
      termsVersion: "v1", termsAcceptedAt: new Date(), termsAcceptedById: owner.id,
    },
  });
  const sess = (u: typeof owner): Sess => ({ user: { id: u.id, name: u.name, email: u.email, role: u.role }, institution: { id: inst.id, name: inst.name } });
  return { inst, sub, owner: sess(owner), member: sess(member) };
}

beforeAll(async () => {
  tierId = (await prisma.planTier.create({ data: { slug: `t-${rnd()}`, name: "T", equipmentLimit: 5, monthlyCents: 1000, annualCents: 10000, partsDiscountPercent: 5, position: 99 } })).id;
});
beforeEach(() => {
  vi.clearAllMocks();
});
afterAll(async () => {
  await prisma.subscription.deleteMany({ where: { institutionId: { in: created } } });
  await prisma.institution.deleteMany({ where: { id: { in: created } } });
  await prisma.planTier.delete({ where: { id: tierId } });
});

describe("cancelamento", () => {
  it("membro não cancela", async () => {
    const x = await make();
    current.value = x.member;
    const r = await cancelSubscriptionAction();
    expect(r.ok).toBe(false);
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).status).toBe("ACTIVE");
  });

  it("dono antes da permanência: recusado e provedor não chamado", async () => {
    const x = await make({ minTermEndsAt: new Date(Date.now() + 30 * DAY) });
    current.value = x.owner;
    const r = await cancelSubscriptionAction();
    expect(r.ok).toBe(false);
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).status).toBe("ACTIVE");
  });

  it("anual não cancela pela área da escola", async () => {
    const x = await make({ billing: "ANNUAL", minTermEndsAt: null });
    current.value = x.owner;
    expect((await cancelSubscriptionAction()).ok).toBe(false);
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
  });

  it("dono depois da permanência: cancela, chama o provedor e avisa por e-mail", async () => {
    const x = await make();
    current.value = x.owner;
    expect(await cancelSubscriptionAction()).toEqual({ ok: true });
    expect(provider.cancelSubscription).toHaveBeenCalledOnce();
    expect(provider.cancelSubscription).toHaveBeenCalledWith(x.sub.mpPreapprovalId);
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } });
    expect(s.status).toBe("CANCELED");
    expect(s.canceledAt).not.toBeNull();
    expect(s.cancelReason).toBe("cancelada pela escola");
    expect(sendCancel).toHaveBeenCalledOnce();
  });

  it("dois cancelamentos em paralelo chamam o provedor uma vez", async () => {
    const x = await make();
    current.value = x.owner;
    const [a, b] = await Promise.all([cancelSubscriptionAction(), cancelSubscriptionAction()]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const lost = a.ok ? b : a;
    expect(lost).toEqual({ ok: false, error: "Cancelamento já em andamento." });
    expect(provider.cancelSubscription).toHaveBeenCalledOnce();
  });

  it("trava velha (mais de 2 minutos) não impede o cancelamento", async () => {
    const x = await make();
    current.value = x.owner;
    await prisma.subscriptionEvent.create({
      data: { subscriptionId: x.sub.id, type: "cancel", message: "velha", dedupeKey: `cancel:${x.sub.id}`, createdAt: new Date(Date.now() - 3 * 60_000) },
    });
    expect(await cancelSubscriptionAction()).toEqual({ ok: true });
    expect(provider.cancelSubscription).toHaveBeenCalledOnce();
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).status).toBe("CANCELED");
  });

  it("trava recente ainda bloqueia", async () => {
    const x = await make();
    current.value = x.owner;
    await prisma.subscriptionEvent.create({ data: { subscriptionId: x.sub.id, type: "cancel", message: "nova", dedupeKey: `cancel:${x.sub.id}` } });
    expect(await cancelSubscriptionAction()).toEqual({ ok: false, error: "Cancelamento já em andamento." });
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).status).toBe("ACTIVE");
  });

  it("falha do provedor: status intacto, trava liberada e nova tentativa possível", async () => {
    const x = await make();
    current.value = x.owner;
    provider.cancelSubscription.mockRejectedValueOnce(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await cancelSubscriptionAction();
    spy.mockRestore();
    expect(r).toEqual({ ok: false, error: "Não conseguimos cancelar agora. Tente de novo em instantes." });
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: x.sub.id } })).status).toBe("ACTIVE");
    expect(await prisma.subscriptionEvent.count({ where: { dedupeKey: `cancel:${x.sub.id}` } })).toBe(0);
    expect(sendCancel).not.toHaveBeenCalled();
    expect(await cancelSubscriptionAction()).toEqual({ ok: true });
  });
});

describe("troca de cartão", () => {
  it("membro não troca", async () => {
    const x = await make();
    current.value = x.member;
    expect((await updateCardAction("tok")).ok).toBe(false);
    expect(provider.updateSubscriptionCard).not.toHaveBeenCalled();
  });

  it("anual ou cancelada não troca", async () => {
    const a = await make({ billing: "ANNUAL", minTermEndsAt: null });
    current.value = a.owner;
    expect((await updateCardAction("tok")).ok).toBe(false);
    const c = await make({ status: "CANCELED" });
    current.value = c.owner;
    expect((await updateCardAction("tok")).ok).toBe(false);
    expect(provider.updateSubscriptionCard).not.toHaveBeenCalled();
  });

  it("dono do mensal troca e fica o registro, sem o token", async () => {
    const x = await make({ status: "PAST_DUE" });
    current.value = x.owner;
    expect(await updateCardAction("tok-secreto")).toEqual({ ok: true });
    expect(provider.updateSubscriptionCard).toHaveBeenCalledWith(x.sub.mpPreapprovalId, "tok-secreto");
    const ev = await prisma.subscriptionEvent.findMany({ where: { subscriptionId: x.sub.id } });
    expect(ev.map((e) => e.message)).toContain("Cartão atualizado pela escola");
    expect(JSON.stringify(ev)).not.toContain("tok-secreto");
  });

  it("erro do provedor devolve mensagem e o log não leva o token", async () => {
    const x = await make();
    current.value = x.owner;
    provider.updateSubscriptionCard.mockRejectedValueOnce(new Error("Mercado Pago recusou (400)"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await updateCardAction("tok-secreto");
    const logged = JSON.stringify(spy.mock.calls);
    spy.mockRestore();
    expect(r).toEqual({ ok: false, error: "Não conseguimos atualizar o cartão. Confira os dados ou use outro cartão." });
    expect(logged).not.toContain("tok-secreto");
  });

  it("limite de 5 trocas por hora", async () => {
    const x = await make();
    current.value = x.owner;
    for (let i = 0; i < 5; i++) expect((await updateCardAction("t")).ok).toBe(true);
    expect((await updateCardAction("t")).ok).toBe(false);
    expect(provider.updateSubscriptionCard).toHaveBeenCalledTimes(5);
  });
});

describe("faturas", () => {
  it("lista só as da instituição, da mais nova para a mais antiga; escola B não paga fatura de A", async () => {
    const a = await make({ billing: "ANNUAL", minTermEndsAt: null });
    const b = await make({ billing: "ANNUAL", minTermEndsAt: null });
    const mk = (subscriptionId: string, n: number, extra = {}) =>
      prisma.invoice.create({ data: { subscriptionId, amountCents: 1000, periodStart: new Date(Date.now() + n * DAY), periodEnd: new Date(Date.now() + (n + 30) * DAY), dueAt: new Date(), ...extra } });
    const old = await mk(a.sub.id, -400, { status: "PAID", method: "PIX", paidAt: new Date() });
    const recent = await mk(a.sub.id, 0);
    const other = await mk(b.sub.id, 0);

    const list = await listInvoices(a.inst.id);
    expect(list.map((i) => i.id)).toEqual([recent.id, old.id]);
    expect(list.find((i) => i.id === old.id)).toMatchObject({ status: "PAID", method: "PIX" });
    expect((await listInvoices(b.inst.id)).map((i) => i.id)).toEqual([other.id]);

    const prev = { P: process.env.PAYMENT_PROVIDER };
    process.env.PAYMENT_PROVIDER = "fake";
    current.value = b.owner;
    const r = await handleInvoicePay({ invoiceId: recent.id, method: "PIX" }, new Headers({ "x-forwarded-for": `10.0.0.${randomInt(250)}` }));
    if (prev.P === undefined) delete process.env.PAYMENT_PROVIDER;
    else process.env.PAYMENT_PROVIDER = prev.P;
    expect(r.status).toBe(404);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: recent.id } })).status).toBe("OPEN");
  });
});
