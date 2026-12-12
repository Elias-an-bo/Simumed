import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac, randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { FakePaymentProvider } from "@/lib/payments/fake";
import type { AuthorizedPayment, ProviderSubscription } from "@/lib/payments/types";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
const sendEmail = vi.fn();
vi.mock("@/lib/email/send", async (orig) => ({ ...(await orig<typeof import("@/lib/email/send")>()), sendEmail: (...a: unknown[]) => sendEmail(...a) }));

import { payMonthly, startSignup } from "@/lib/plano/assinar";
import { unresolvedManualReviews } from "@/lib/plano/pendencias";
import { handleAuthorizedPaymentNotification, handlePreapprovalNotification } from "@/lib/plano/webhook";
import { signupSchema } from "@/lib/plano/schema";
import { isValidCNPJ } from "@/lib/documents";
import { POST } from "@/app/api/webhooks/mercadopago/route";

const tag = Math.random().toString(36).slice(2, 8);
const cnpjs: string[] = [];
const tierIds: string[] = [];
let slug: string;
let seq = 0;
const DAY = 86_400_000;

function newCnpj() {
  for (;;) {
    const d = Array.from({ length: 12 }, () => randomInt(10));
    const calc = (n: number[], w: number[]) => {
      const r = n.reduce((s, x, i) => s + x * w[i], 0) % 11;
      return r < 2 ? 0 : 11 - r;
    };
    d.push(calc(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
    d.push(calc(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
    const s = d.join("");
    if (isValidCNPJ(s) && !cnpjs.includes(s)) {
      cnpjs.push(s);
      return s;
    }
  }
}

function form(billing: "MONTHLY_CARD" | "ANNUAL" = "MONTHLY_CARD") {
  seq++;
  return signupSchema.parse({
    tierSlug: slug,
    billing,
    institution: { name: "Escola Teste", legalName: "Escola Teste LTDA", cnpj: newCnpj(), cep: "01310-100", street: "Av. Paulista", streetNumber: "1000", district: "Bela Vista", city: "São Paulo", state: "sp" },
    owner: { name: "Maria Souza", email: `wh-${tag}-${seq}@exemplo.com`, phone: "(11) 98765-4321" },
    acceptTerms: true,
    website: "",
  });
}

/** Assinatura PENDING já ligada a uma preapproval. */
async function pendingSub(link = true) {
  const { subscriptionId } = await startSignup(form(), "10.1.0.1");
  const preId = `pre-${tag}-${seq}`;
  if (link) await prisma.subscription.update({ where: { id: subscriptionId }, data: { mpPreapprovalId: preId } });
  return { subscriptionId, preId };
}

function stubPre(over: Partial<ProviderSubscription> & { id: string }) {
  return vi.spyOn(FakePaymentProvider.prototype, "getSubscription").mockImplementation(async () => ({ status: "authorized", externalReference: null, nextPaymentDate: null, ...over }));
}
function stubAp(over: Partial<AuthorizedPayment> & { id: string; preapprovalId: string }, extra: Record<string, Partial<AuthorizedPayment>> = {}) {
  return vi.spyOn(FakePaymentProvider.prototype, "getAuthorizedPayment").mockImplementation(async (id: string) => ({
    status: "processed", paymentId: "9001", paymentStatus: "approved", amountCents: 39000, debitDate: new Date(), ...over, ...(extra[id] ?? {}), id,
  }));
}

const sub = (id: string) => prisma.subscription.findUniqueOrThrow({ where: { id } });
const events = (id: string, startsWith: string) => prisma.subscriptionEvent.findMany({ where: { subscriptionId: id, dedupeKey: { startsWith } } });
const failedMails = () => sendEmail.mock.calls.filter((c) => /recusad/i.test(String(c[0].subject)));
const welcomeMails = () => sendEmail.mock.calls.filter((c) => /ativo/i.test(String(c[0].subject)));

beforeAll(async () => {
  slug = `wh-${tag}`;
  const t = await prisma.planTier.create({ data: { slug, name: "Essencial", equipmentLimit: 5, monthlyCents: 39000, annualCents: 390000, partsDiscountPercent: 15, position: 91 } });
  tierIds.push(t.id);
  await prisma.settings.upsert({ where: { id: "default" }, update: { planGraceDays: 30, planMinMonths: 6 }, create: { id: "default" } });
});

afterAll(async () => {
  const insts = await prisma.institution.findMany({ where: { cnpj: { in: cnpjs } }, select: { id: true } });
  const ids = insts.map((i) => i.id);
  await prisma.subscription.deleteMany({ where: { institutionId: { in: ids } } });
  await prisma.institution.deleteMany({ where: { id: { in: ids } } });
  await prisma.planTier.deleteMany({ where: { id: { in: tierIds } } });
});

beforeEach(() => {
  vi.restoreAllMocks();
  sendEmail.mockReset();
  sendEmail.mockResolvedValue(true);
});

describe("webhook de preapproval", () => {
  it("a mesma notificação duas vezes: um evento, um e-mail, uma ativação", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    await handlePreapprovalNotification(preId);
    expect((await sub(subscriptionId)).status).toBe("ACTIVE");
    expect(await events(subscriptionId, `pre:${preId}:`)).toHaveLength(1);
    expect(welcomeMails()).toHaveLength(1);
  });

  it("cancelled e depois authorized: continua CANCELED", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "cancelled", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    const s = await sub(subscriptionId);
    expect(s.status).toBe("CANCELED");
    expect(s.canceledAt).not.toBeNull();
    expect(s.cancelReason).toBe("cancelada no Mercado Pago");
    expect(s.mpPreapprovalId).toBe(preId);
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription");
    await handlePreapprovalNotification(preId);
    expect((await sub(subscriptionId)).status).toBe("CANCELED");
    expect(welcomeMails()).toHaveLength(0);
    // o provedor já a considera authorized de novo: cancela de vez, sem mexer na assinatura (rede de segurança)
    expect(cancel).toHaveBeenCalledWith(preId);
  });

  it("grafia 'canceled' também cancela", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "canceled", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    expect((await sub(subscriptionId)).status).toBe("CANCELED");
  });

  it("preapproval desconhecida: ignorada", async () => {
    stubPre({ id: `pre-nenhuma-${tag}`, externalReference: null });
    expect(await handlePreapprovalNotification(`pre-nenhuma-${tag}`)).toEqual({ ignored: true });
  });

  it("achada pela external_reference com vínculo vazio: liga e ativa", async () => {
    const { subscriptionId, preId } = await pendingSub(false);
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    const s = await sub(subscriptionId);
    expect(s.status).toBe("ACTIVE");
    expect(s.mpPreapprovalId).toBe(preId);
  });

  it("assinatura CANCELED + preapproval extra authorized: cancela no provedor, registra e não muda a assinatura", async () => {
    const { subscriptionId } = await pendingSub(false);
    await prisma.subscription.update({ where: { id: subscriptionId }, data: { status: "CANCELED", canceledAt: new Date() } });
    const preId = `pre-extra-${tag}`;
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription");
    await handlePreapprovalNotification(preId);
    await handlePreapprovalNotification(preId);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(preId);
    const s = await sub(subscriptionId);
    expect(s.status).toBe("CANCELED");
    expect(s.mpPreapprovalId).toBeNull();
    expect(await events(subscriptionId, `orphan:${preId}`)).toHaveLength(1);
  });

  it("cobrança aprovada em assinatura CANCELED: revisão manual pendente e preapproval cancelada no provedor", async () => {
    const { subscriptionId, preId } = await pendingSub();
    await prisma.subscription.update({ where: { id: subscriptionId }, data: { status: "CANCELED", canceledAt: new Date() } });
    stubAp({ id: "ap-late-" + tag, preapprovalId: preId });
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription");
    await handleAuthorizedPaymentNotification("ap-late-" + tag);
    expect(cancel).toHaveBeenCalledWith(preId);
    expect((await sub(subscriptionId)).status).toBe("CANCELED");
    const pending = await unresolvedManualReviews();
    expect(pending.some((e) => e.subscription.id === subscriptionId && e.message.includes("Estorne"))).toBe(true);
  });

  it("assinatura ligada a OUTRA preapproval: cancela a extra e não altera nada", async () => {
    const { subscriptionId, preId } = await pendingSub();
    const extra = `pre-outra-${tag}`;
    stubPre({ id: extra, status: "authorized", externalReference: subscriptionId });
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription");
    await handlePreapprovalNotification(extra);
    expect(cancel).toHaveBeenCalledWith(extra);
    const s = await sub(subscriptionId);
    expect(s.status).toBe("PENDING");
    expect(s.mpPreapprovalId).toBe(preId);
  });

  it("falha ao cancelar a extra: registra para revisão manual e responde normalmente", async () => {
    const { subscriptionId } = await pendingSub();
    const extra = `pre-falha-${tag}`;
    stubPre({ id: extra, status: "authorized", externalReference: subscriptionId });
    vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription").mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await handlePreapprovalNotification(extra);
    const ev = await events(subscriptionId, `orphan:${extra}`);
    expect(ev).toHaveLength(1);
    expect(ev[0].message).toMatch(/revis/i);
    expect(ev[0].type).toBe("manual-review");
  });
});

describe("rodada de correções", () => {
  it("preapproval rejected com assinatura PENDING: CANCELED, vínculo mantido", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "rejected", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    const s = await sub(subscriptionId);
    expect(s.status).toBe("CANCELED");
    expect(s.cancelReason).toBe("cancelada no Mercado Pago");
    expect(s.mpPreapprovalId).toBe(preId);
  });

  it("cobrança agendada, pendente ou cancelada em assinatura ACTIVE não muda o status", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    stubAp({ id: "ap-s", preapprovalId: preId, status: "scheduled", paymentStatus: null, paymentId: null });
    await handleAuthorizedPaymentNotification("ap-s");
    stubAp({ id: "ap-p", preapprovalId: preId, status: "processed", paymentStatus: "in_process" });
    await handleAuthorizedPaymentNotification("ap-p");
    stubAp({ id: "ap-c", preapprovalId: preId, status: "cancelled", paymentStatus: null, paymentId: null });
    await handleAuthorizedPaymentNotification("ap-c");
    expect((await sub(subscriptionId)).status).toBe("ACTIVE");
    expect(failedMails()).toHaveLength(0);
    expect(await events(subscriptionId, "ap:")).toHaveLength(3);
  });

  it("authorized, paused, authorized, paused termina PAST_DUE", async () => {
    const { subscriptionId, preId } = await pendingSub();
    for (const status of ["authorized", "paused", "authorized", "paused"]) {
      stubPre({ id: preId, status, externalReference: subscriptionId });
      await handlePreapprovalNotification(preId);
    }
    expect((await sub(subscriptionId)).status).toBe("PAST_DUE");
    expect(welcomeMails()).toHaveLength(1);
  });

  it("authorized repetido depois de cobrança recusada continua PAST_DUE; cobrança aprovada volta a ACTIVE", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    stubAp({ id: "ap-pd", preapprovalId: preId, status: "processed", paymentStatus: "rejected" });
    await handleAuthorizedPaymentNotification("ap-pd");
    expect((await sub(subscriptionId)).status).toBe("PAST_DUE");
    await handlePreapprovalNotification(preId);
    expect((await sub(subscriptionId)).status).toBe("PAST_DUE");
    stubAp({ id: "ap-pd", preapprovalId: preId, status: "processed", paymentStatus: "approved", debitDate: new Date(Date.now() + DAY) });
    await handleAuthorizedPaymentNotification("ap-pd");
    expect((await sub(subscriptionId)).status).toBe("ACTIVE");
  });

  it("cancelled + cobrança aprovada simultâneas nunca terminam ACTIVE", async () => {
    for (let i = 0; i < 5; i++) {
      const { subscriptionId, preId } = await pendingSub();
      stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
      await handlePreapprovalNotification(preId);
      stubAp({ id: `ap-race-${tag}-${i}`, preapprovalId: preId, status: "processed", paymentStatus: "rejected" });
      await Promise.all([
        handleAuthorizedPaymentNotification(`ap-race-${tag}-${i}`),
        (async () => {
          stubPre({ id: preId, status: "cancelled", externalReference: subscriptionId });
          await handlePreapprovalNotification(preId);
        })(),
      ]);
      expect((await sub(subscriptionId)).status).toBe("CANCELED");
    }
  });

  it("duas cobranças aprovadas simultâneas: o período fica no mais recente", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId, new Date("2026-01-01T12:00:00Z"));
    const late = new Date("2026-03-01T12:00:00Z");
    const early = new Date("2026-02-01T12:00:00Z");
    stubAp({ id: "ap-late", preapprovalId: preId, debitDate: late }, { "ap-early": { debitDate: early, paymentId: "9003" } });
    await Promise.all([handleAuthorizedPaymentNotification("ap-early"), handleAuthorizedPaymentNotification("ap-late")]);
    expect((await sub(subscriptionId)).currentPeriodStart!.toISOString()).toBe(late.toISOString());
  });
});

describe("webhook de cobrança autorizada", () => {
  it("aprovada antes do authorized: ACTIVE e fatura paga, sem ativar duas vezes", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubAp({ id: "ap-1", preapprovalId: preId, debitDate: new Date() });
    await handleAuthorizedPaymentNotification("ap-1");
    let s = await sub(subscriptionId);
    expect(s.status).toBe("ACTIVE");
    const inv = await prisma.invoice.findMany({ where: { subscriptionId } });
    expect(inv).toHaveLength(1);
    expect(inv[0].status).toBe("PAID");
    expect(inv[0].authorizedPaymentId).toBe("ap-1");
    expect(inv[0].amountCents).toBe(39000);
    expect(welcomeMails()).toHaveLength(1);
    // chega o authorized depois
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    s = await sub(subscriptionId);
    expect(s.status).toBe("ACTIVE");
    expect(welcomeMails()).toHaveLength(1);
    expect(await events(subscriptionId, "ap:")).toHaveLength(1);
  });

  it("repetida: uma fatura, um evento", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubAp({ id: "ap-2", preapprovalId: preId });
    await handleAuthorizedPaymentNotification("ap-2");
    await handleAuthorizedPaymentNotification("ap-2");
    expect(await prisma.invoice.count({ where: { subscriptionId } })).toBe(1);
    expect(await events(subscriptionId, "ap:ap-2")).toHaveLength(1);
  });

  it("cobrança de dezembro aprovada depois da de janeiro: período continua o de janeiro", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId, new Date("2026-01-01T12:00:00Z"));
    const jan = new Date("2026-02-01T12:00:00Z");
    const dec = new Date("2026-01-01T12:00:00Z");
    stubAp({ id: "ap-jan", preapprovalId: preId, debitDate: jan }, { "ap-dez": { debitDate: dec, paymentId: "9002" } });
    await handleAuthorizedPaymentNotification("ap-jan");
    let s = await sub(subscriptionId);
    expect(s.currentPeriodStart!.toISOString()).toBe(jan.toISOString());
    const end = s.currentPeriodEnd!.toISOString();
    await handleAuthorizedPaymentNotification("ap-dez");
    s = await sub(subscriptionId);
    expect(s.currentPeriodStart!.toISOString()).toBe(jan.toISOString());
    expect(s.currentPeriodEnd!.toISOString()).toBe(end);
    expect(await prisma.invoice.count({ where: { subscriptionId, status: "PAID" } })).toBe(2);
  });

  it("recusada: PAST_DUE e um e-mail; recusa repetida e reciclada não reenviam; aprovada depois volta a ACTIVE", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    await handlePreapprovalNotification(preId);
    sendEmail.mockClear();
    stubAp({ id: "ap-r", preapprovalId: preId, status: "processed", paymentStatus: "rejected", paymentId: "9100" });
    await handleAuthorizedPaymentNotification("ap-r");
    await handleAuthorizedPaymentNotification("ap-r");
    expect((await sub(subscriptionId)).status).toBe("PAST_DUE");
    expect(failedMails()).toHaveLength(1);
    expect(failedMails()[0][0].to).toContain("wh-");
    stubAp({ id: "ap-r", preapprovalId: preId, status: "recycling", paymentStatus: "rejected", paymentId: "9101" });
    await handleAuthorizedPaymentNotification("ap-r");
    expect(failedMails()).toHaveLength(1);
    stubAp({ id: "ap-r", preapprovalId: preId, status: "processed", paymentStatus: "approved", paymentId: "9102", debitDate: new Date(Date.now() + DAY) });
    await handleAuthorizedPaymentNotification("ap-r");
    expect((await sub(subscriptionId)).status).toBe("ACTIVE");
    expect(await prisma.invoice.count({ where: { subscriptionId, status: "PAID" } })).toBe(1);
  });

  it("cobrança que chega antes do vínculo: acha pela external_reference, liga e aplica", async () => {
    const { subscriptionId, preId } = await pendingSub(false);
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    stubAp({ id: "ap-3", preapprovalId: preId });
    expect(await handleAuthorizedPaymentNotification("ap-3")).not.toEqual({ ignored: true });
    const s = await sub(subscriptionId);
    expect(s.mpPreapprovalId).toBe(preId);
    expect(s.status).toBe("ACTIVE");
  });

  it("assinatura nunca achada: ignorada", async () => {
    stubAp({ id: "ap-4", preapprovalId: `pre-x-${tag}` });
    stubPre({ id: `pre-x-${tag}`, externalReference: null });
    expect(await handleAuthorizedPaymentNotification("ap-4")).toEqual({ ignored: true });
  });

  it("não usa a data do débito como 'agora' na ativação (link de acesso vale 15 minutos a partir de agora)", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubAp({ id: "ap-5", preapprovalId: preId, debitDate: new Date(Date.now() - 30 * DAY) });
    await handleAuthorizedPaymentNotification("ap-5");
    const s = await sub(subscriptionId);
    expect(Date.now() - s.startedAt!.getTime()).toBeLessThan(60_000);
    expect(welcomeMails()[0][0].html).toContain("confirmar?t=");
  });
});

describe("payMonthly com o webhook chegando primeiro", () => {
  it("webhook liga e ativa antes do update do payMonthly: um ACTIVE, sem cancelar, um e-mail", async () => {
    const { subscriptionId } = await startSignup(form(), "10.1.0.9");
    const real = FakePaymentProvider.prototype.createSubscription;
    vi.spyOn(FakePaymentProvider.prototype, "createSubscription").mockImplementationOnce(async function (this: FakePaymentProvider, ...a) {
      const created = await real.apply(this, a);
      stubPre({ id: created.id, status: "authorized", externalReference: subscriptionId });
      await handlePreapprovalNotification(created.id);
      return created;
    });
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription");
    const r = await payMonthly(subscriptionId, "ok");
    expect(r.status).toBe("ACTIVE");
    expect(cancel).not.toHaveBeenCalled();
    expect((await sub(subscriptionId)).status).toBe("ACTIVE");
    expect(welcomeMails()).toHaveLength(1);
  });
});

describe("rota", () => {
  const secret = "segredo-teste-wh";
  function req(type: string, id: string) {
    const rid = `req-${Math.random()}`;
    const ts = "1700000000";
    const v1 = createHmac("sha256", secret).update(`id:${id.toLowerCase()};request-id:${rid};ts:${ts};`).digest("hex");
    return new Request(`http://localhost/api/webhooks/mercadopago?type=${type}&data.id=${id}`, {
      method: "POST",
      headers: { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": rid },
      body: JSON.stringify({ type, data: { id } }),
    });
  }
  beforeEach(() => {
    process.env.MERCADOPAGO_WEBHOOK_SECRET = secret;
  });

  it("payment com fatura:<id> paga a fatura e não procura pedido", async () => {
    const { subscriptionId } = await startSignup(form("ANNUAL"), "10.1.0.8");
    const inv = await prisma.invoice.findFirstOrThrow({ where: { subscriptionId } });
    await prisma.invoice.update({ where: { id: inv.id }, data: { paymentId: `pay-${tag}` } });
    vi.spyOn(FakePaymentProvider.prototype, "getPayment").mockResolvedValue({ id: `pay-${tag}`, status: "approved", externalReference: `fatura:${inv.id}` } as never);
    const orderSpy = vi.spyOn(prisma.order, "findUnique");
    const res = await POST(req("payment", `pay-${tag}`));
    expect(res.status).toBe(200);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("PAID");
    expect(orderSpy).not.toHaveBeenCalled();
  });

  it("subscription_preapproval pela rota ativa a assinatura; erro do provedor vira 500", async () => {
    const { subscriptionId, preId } = await pendingSub();
    stubPre({ id: preId, status: "authorized", externalReference: subscriptionId });
    expect((await POST(req("subscription_preapproval", preId))).status).toBe(200);
    expect((await sub(subscriptionId)).status).toBe("ACTIVE");
    vi.spyOn(FakePaymentProvider.prototype, "getSubscription").mockRejectedValue(new Error("falha"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(req("subscription_preapproval", preId))).status).toBe(500);
  });
});
