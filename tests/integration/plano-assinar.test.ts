import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { FakePaymentProvider } from "@/lib/payments/fake";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
const sendEmail = vi.fn();
vi.mock("@/lib/email/send", async (orig) => ({ ...(await orig<typeof import("@/lib/email/send")>()), sendEmail: (...a: unknown[]) => sendEmail(...a) }));

import { activateSubscription, payMonthly, SignupError, startSignup } from "@/lib/plano/assinar";
import { applyInvoicePayment, payInvoice } from "@/lib/plano/faturas";
import { getPendingCounts, unresolvedManualReviews } from "@/lib/plano/pendencias";
import { signupSchema } from "@/lib/plano/schema";
import { isValidCNPJ } from "@/lib/documents";

const tag = Math.random().toString(36).slice(2, 8);
const cnpjs: string[] = [];
const tierIds: string[] = [];
let essencialSlug: string;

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

let seq = 0;
function form(over: Record<string, unknown> = {}, inst: Record<string, unknown> = {}) {
  seq++;
  return signupSchema.parse({
    tierSlug: essencialSlug,
    billing: "MONTHLY_CARD",
    institution: { name: "Escola Teste", legalName: "Escola Teste LTDA", cnpj: newCnpj(), cep: "01310-100", street: "Av. Paulista", streetNumber: "1000", district: "Bela Vista", city: "São Paulo", state: "sp", ...inst },
    owner: { name: "Maria Souza", email: `maria-${tag}-${seq}@exemplo.com`, phone: "(11) 98765-4321" },
    acceptTerms: true,
    website: "",
    ...over,
  });
}

beforeAll(async () => {
  essencialSlug = `essencial-${tag}`;
  const t = await prisma.planTier.create({ data: { slug: essencialSlug, name: "Essencial", equipmentLimit: 5, monthlyCents: 39000, annualCents: 390000, partsDiscountPercent: 15, position: 90 } });
  tierIds.push(t.id);
  await prisma.settings.upsert({ where: { id: "default" }, update: { planGraceDays: 30, planMinMonths: 6, maxInstallments: 10 }, create: { id: "default" } });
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

async function rejectsWith(p: Promise<unknown>, code: string) {
  const e = await p.then(() => null, (x) => x);
  expect(e).toBeInstanceOf(SignupError);
  expect((e as SignupError).code).toBe(code);
  return e as SignupError;
}

describe("signupSchema", () => {
  it("recusa CNPJ inválido, termos não aceitos e campo-isca preenchido", () => {
    const base = { tierSlug: "x", billing: "ANNUAL", institution: { name: "Escola", legalName: "E LTDA", cnpj: "11111111111111", cep: "01310100", street: "Rua A", streetNumber: "1", district: "Centro", city: "Cidade", state: "SP" }, owner: { name: "Maria Souza", email: "a@b.co", phone: "11987654321" }, acceptTerms: true, website: "" };
    expect(signupSchema.safeParse(base).success).toBe(false);
    const ok = { ...base, institution: { ...base.institution, cnpj: newCnpj() } };
    expect(signupSchema.safeParse(ok).success).toBe(true);
    expect(signupSchema.safeParse({ ...ok, acceptTerms: false }).success).toBe(false);
    expect(signupSchema.safeParse({ ...ok, website: "http://spam" }).success).toBe(false);
  });
});

describe("assinatura mensal no cartão", () => {
  it("cartão aprovado: ACTIVE, carência e permanência gravadas, um e-mail de boas-vindas com link", async () => {
    const r = await startSignup(form(), "10.0.0.1");
    expect(r.invoiceId).toBeNull();
    const pending = await prisma.subscription.findUniqueOrThrow({ where: { id: r.subscriptionId } });
    expect(pending.status).toBe("PENDING");
    expect(pending.priceCents).toBe(39000);
    expect(pending.termsAcceptedIp).toBe("10.0.0.1");
    expect(pending.termsAcceptedById).toBeTruthy();

    const out = await payMonthly(r.subscriptionId, "ok");
    expect(out.status).toBe("ACTIVE");
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: r.subscriptionId } });
    expect(sub.status).toBe("ACTIVE");
    expect(sub.mpPreapprovalId).toMatch(/^fake-sub-/);
    const day = 86_400_000;
    expect(Math.round((sub.graceEndsAt!.getTime() - sub.startedAt!.getTime()) / day)).toBe(30);
    expect(sub.minTermEndsAt).not.toBeNull();
    expect(sub.currentPeriodEnd!.getTime()).toBeGreaterThan(sub.startedAt!.getTime());

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const msg = sendEmail.mock.calls[0][0];
    expect(msg.to).toContain("maria-");
    expect(msg.html).toContain("Essencial");
    expect(msg.html).toContain("/area-da-escola/entrar/confirmar?t=");
    expect(msg.html).toContain("15 minutos");
    expect(msg.html).toMatch(/https?:\/\/[^"\s<]+\/area-da-escola\/entrar\./);
    expect(msg.text).toMatch(/https?:\/\/\S+\/area-da-escola\/entrar\./);
  });

  it("duas chamadas simultâneas: uma ativa, a outra recebe busy; o provedor é chamado uma vez", async () => {
    const spy = vi.spyOn(FakePaymentProvider.prototype, "createSubscription");
    const { subscriptionId } = await startSignup(form(), "10.0.0.2");
    const rs = await Promise.allSettled([payMonthly(subscriptionId, "ok"), payMonthly(subscriptionId, "ok")]);
    const ok = rs.filter((r) => r.status === "fulfilled");
    const bad = rs.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(bad).toHaveLength(1);
    expect(bad[0].reason).toBeInstanceOf(SignupError);
    expect(bad[0].reason.code).toBe("busy");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("segunda chamada enquanto a primeira ainda está dentro do provedor recebe busy", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const real = FakePaymentProvider.prototype.createSubscription;
    const spy = vi.spyOn(FakePaymentProvider.prototype, "createSubscription").mockImplementationOnce(async function (this: FakePaymentProvider, ...a) {
      await gate;
      return real.apply(this, a);
    });
    const { subscriptionId } = await startSignup(form(), "10.0.0.3");
    const first = payMonthly(subscriptionId, "ok");
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 300));
    const e = await rejectsWith(payMonthly(subscriptionId, "ok"), "busy");
    expect(e.message).toBe("Pagamento já em processamento. Aguarde alguns segundos.");
    expect(spy).toHaveBeenCalledTimes(1);
    release();
    expect((await first).status).toBe("ACTIVE");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("trava abandonada há mais de 2 minutos não bloqueia: registra resultado e segue com a próxima", async () => {
    const { subscriptionId } = await startSignup(form(), "10.0.0.4");
    await prisma.subscriptionEvent.create({
      data: { subscriptionId, type: "attempt", message: "Tentativa 1", dedupeKey: `attempt:${subscriptionId}:1`, createdAt: new Date(Date.now() - 3 * 60_000) },
    });
    expect((await payMonthly(subscriptionId, "ok")).status).toBe("ACTIVE");
    const keys = (await prisma.subscriptionEvent.findMany({ where: { subscriptionId, dedupeKey: { startsWith: "attempt:" } } })).map((e) => e.dedupeKey);
    expect(keys).toContain(`attempt:${subscriptionId}:2`);
  });

  it("marcador de trava abandonada antigo não vira trava: tentativa em andamento + segunda chamada = busy", async () => {
    const { subscriptionId } = await startSignup(form(), "10.0.0.20");
    const old = new Date(Date.now() - 3 * 60_000);
    await prisma.subscriptionEvent.create({ data: { subscriptionId, type: "attempt", message: "Tentativa 1", dedupeKey: `attempt:${subscriptionId}:1`, createdAt: old } });
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const real = FakePaymentProvider.prototype.createSubscription;
    const spy = vi.spyOn(FakePaymentProvider.prototype, "createSubscription").mockImplementationOnce(async function (this: FakePaymentProvider, ...a) {
      await gate;
      return real.apply(this, a);
    });
    const first = payMonthly(subscriptionId, "ok"); // fecha a trava 1 (marcador) e toma a 2
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await prisma.subscriptionEvent.updateMany({ where: { subscriptionId, dedupeKey: `attempt:${subscriptionId}:1:abandoned` }, data: { createdAt: old } });
    await rejectsWith(payMonthly(subscriptionId, "ok"), "busy");
    release();
    expect((await first).status).toBe("ACTIVE");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("cartão recusado: continua PENDING, devolve a mensagem e uma nova tentativa funciona", async () => {
    const { subscriptionId } = await startSignup(form(), "10.0.0.5");
    const bad = await payMonthly(subscriptionId, "recusar");
    expect(bad.status).toBe("PENDING");
    expect(bad.message).toBe("Cartão recusado. Confira os dados ou use outro cartão.");
    expect(sendEmail).not.toHaveBeenCalled();
    const good = await payMonthly(subscriptionId, "ok");
    expect(good.status).toBe("ACTIVE");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("erro do provedor conta como recusa e o token do cartão não vai para o log", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(FakePaymentProvider.prototype, "createSubscription").mockRejectedValueOnce(new Error("Mercado Pago 400: falha na chamada de assinatura"));
    const { subscriptionId } = await startSignup(form(), "10.0.0.6");
    const r = await payMonthly(subscriptionId, "tok-secreto-123");
    expect(r.status).toBe("PENDING");
    expect(r.message).toBe("Cartão recusado. Confira os dados ou use outro cartão.");
    expect(JSON.stringify(err.mock.calls)).not.toContain("tok-secreto-123");
    expect(JSON.stringify(await prisma.subscriptionEvent.findMany({ where: { subscriptionId } }))).not.toContain("tok-secreto-123");
    expect((await payMonthly(subscriptionId, "ok")).status).toBe("ACTIVE");
  });

  it("status pending do provedor: guarda o id e espera o webhook", async () => {
    vi.spyOn(FakePaymentProvider.prototype, "createSubscription").mockResolvedValueOnce({ id: `fake-sub-pend-${tag}`, status: "pending", externalReference: null, nextPaymentDate: null });
    const { subscriptionId } = await startSignup(form(), "10.0.0.7");
    const r = await payMonthly(subscriptionId, "ok");
    expect(r.status).toBe("PENDING");
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    expect(sub.mpPreapprovalId).toBe(`fake-sub-pend-${tag}`);
    await rejectsWith(payMonthly(subscriptionId, "ok"), "not-payable");
  });

  it("assinatura ativa não é cobrada de novo", async () => {
    const { subscriptionId } = await startSignup(form(), "10.0.0.8");
    await payMonthly(subscriptionId, "ok");
    await rejectsWith(payMonthly(subscriptionId, "ok"), "not-payable");
  });

  it("activateSubscription chamada duas vezes em paralelo ativa e envia um e-mail só", async () => {
    const { subscriptionId } = await startSignup(form(), "10.0.0.9");
    await Promise.all([activateSubscription(subscriptionId), activateSubscription(subscriptionId)]);
    await activateSubscription(subscriptionId);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("cadastro da instituição", () => {
  it("CNPJ com assinatura ativa: already-active", async () => {
    const input = form();
    const { subscriptionId } = await startSignup(input, "10.0.1.1");
    await payMonthly(subscriptionId, "ok");
    await rejectsWith(startSignup(form({}, { cnpj: input.institution.cnpj }), "10.0.1.2"), "already-active");
  });

  it("mesma instituição com dados diferentes: endereço gravado não muda; PENDING antiga é cancelada", async () => {
    const input = form();
    const first = await startSignup(input, "10.0.1.3");
    const again = await startSignup(
      form({ owner: { ...input.owner, name: "Maria Souza" } }, { cnpj: input.institution.cnpj, street: "Rua Outra", city: "Campinas", name: "Outro Nome" }),
      "10.0.1.4",
    );
    expect(again.subscriptionId).not.toBe(first.subscriptionId);
    const inst = await prisma.institution.findUniqueOrThrow({ where: { cnpj: input.institution.cnpj } });
    expect(inst.street).toBe("Av. Paulista");
    expect(inst.city).toBe("São Paulo");
    expect(inst.name).toBe("Escola Teste");
    const old = await prisma.subscription.findUniqueOrThrow({ where: { id: first.subscriptionId } });
    expect(old.status).toBe("CANCELED");
    expect(old.cancelReason).toBe("substituída por nova tentativa");
    expect(await prisma.clientUser.count({ where: { institutionId: inst.id } })).toBe(1);
  });

  it("PENDING substituída que já existe no provedor é cancelada lá; falha no cancelamento não impede o cadastro", async () => {
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription");
    const input = form();
    const first = await startSignup(input, "10.0.1.11");
    await prisma.subscription.update({ where: { id: first.subscriptionId }, data: { mpPreapprovalId: `fake-sub-old-${tag}` } });
    const second = await startSignup(input, "10.0.1.12");
    expect(cancel).toHaveBeenCalledWith(`fake-sub-old-${tag}`);
    expect(cancel).toHaveBeenCalledTimes(1);

    vi.spyOn(console, "error").mockImplementation(() => {});
    cancel.mockRejectedValueOnce(new Error("Mercado Pago 500: falha"));
    await prisma.subscription.update({ where: { id: second.subscriptionId }, data: { mpPreapprovalId: `fake-sub-old2-${tag}` } });
    const third = await startSignup(input, "10.0.1.13");
    expect(third.subscriptionId).toBeTruthy();
    const ev = await prisma.subscriptionEvent.findMany({ where: { subscriptionId: second.subscriptionId, type: "manual-review" } });
    expect(ev.some((e) => e.message.includes("revisar manualmente"))).toBe(true);
  });

  it("e-mail de outra instituição: email-other-institution", async () => {
    const a = form();
    await startSignup(a, "10.0.1.5");
    await rejectsWith(startSignup(form({ owner: a.owner }), "10.0.1.6"), "email-other-institution");
  });

  it("e-mail novo em instituição com plano já iniciado não vira dono por conta própria", async () => {
    const a = form();
    const { subscriptionId } = await startSignup(a, "10.0.1.7");
    await payMonthly(subscriptionId, "ok");
    await prisma.subscription.update({ where: { id: subscriptionId }, data: { status: "CANCELED" } });
    await rejectsWith(startSignup(form({}, { cnpj: a.institution.cnpj }), "10.0.1.8"), "email-other-institution");
  });

  it("cadastro abandonado por uma pessoa não impede o cadastro de outra com o mesmo CNPJ", async () => {
    const a = form();
    await startSignup(a, "10.0.1.20");
    const b = await startSignup(form({}, { cnpj: a.institution.cnpj }), "10.0.1.21");
    const inst = await prisma.institution.findUniqueOrThrow({ where: { cnpj: a.institution.cnpj } });
    expect(await prisma.clientUser.count({ where: { institutionId: inst.id } })).toBe(2);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: b.subscriptionId } })).status).toBe("PENDING");
  });

  it("dois cadastros simultâneos do mesmo CNPJ existente deixam uma única PENDING", async () => {
    const a = form();
    await startSignup(a, "10.0.1.22");
    await Promise.all([startSignup(a, "10.0.1.23"), startSignup(a, "10.0.1.24")]);
    const inst = await prisma.institution.findUniqueOrThrow({ where: { cnpj: a.institution.cnpj } });
    expect(await prisma.subscription.count({ where: { institutionId: inst.id, status: "PENDING" } })).toBe(1);
  });

  it("cadastro novo durante payMonthly em andamento: a assinatura órfã é cancelada no provedor e nada é ativado", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const real = FakePaymentProvider.prototype.createSubscription;
    const spy = vi.spyOn(FakePaymentProvider.prototype, "createSubscription").mockImplementationOnce(async function (this: FakePaymentProvider, ...a) {
      await gate;
      return real.apply(this, a);
    });
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription");
    const input = form();
    const first = await startSignup(input, "10.0.1.25");
    const paying = payMonthly(first.subscriptionId, "ok");
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await startSignup(input, "10.0.1.26");
    release();
    const r = await paying;
    expect(r.status).toBe("CANCELED");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel.mock.calls[0][0]).toMatch(/^fake-sub-/);
    expect(sendEmail).not.toHaveBeenCalled();
    const old = await prisma.subscription.findUniqueOrThrow({ where: { id: first.subscriptionId } });
    expect(old.status).toBe("CANCELED");
    expect(old.mpPreapprovalId).toBeNull();
  });

  it("substituir uma anual cancela a fatura aberta; pagamento tardio gera aviso de estorno", async () => {
    const input = form({ billing: "ANNUAL" });
    const first = await startSignup(input, "10.0.1.27");
    await startSignup(input, "10.0.1.28");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: first.invoiceId! } })).status).toBe("CANCELED");
    await applyInvoicePayment(first.invoiceId!, { id: "pay-late", status: "approved" });
    const reviews = await prisma.subscriptionEvent.findMany({ where: { subscriptionId: first.subscriptionId, type: "manual-review" } });
    expect(reviews.some((n) => n.message.includes("Estorne"))).toBe(true);
    // chega ao cartão e ao resumo diário: conta como revisão manual pendente
    const unresolved = await unresolvedManualReviews();
    expect(unresolved.some((e) => e.subscription.id === first.subscriptionId)).toBe(true);
    expect((await getPendingCounts(new Date())).manualReview).toBeGreaterThanOrEqual(1);
  });

  it("substituir cancela também o plano EXPIRED e a fatura de renovação aberta; a fatura antiga não é mais paga", async () => {
    const input = form({ billing: "ANNUAL" });
    const old = await startSignup(input, "10.0.1.40");
    await applyInvoicePayment(old.invoiceId!, { id: "pay-exp-1", status: "approved" });
    await prisma.subscription.update({ where: { id: old.subscriptionId }, data: { status: "EXPIRED" } });
    const renewal = await prisma.invoice.create({
      data: { subscriptionId: old.subscriptionId, amountCents: 1000, periodStart: new Date(), periodEnd: new Date(Date.now() + 365 * 86_400_000), dueAt: new Date() },
    });
    const fresh = await startSignup(input, "10.0.1.41");
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: old.subscriptionId } })).status).toBe("CANCELED");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: renewal.id } })).status).toBe("CANCELED");
    await rejectsWith(payInvoice(renewal.id, "PIX"), "not-payable");
    const live = await prisma.subscription.count({ where: { institutionId: (await prisma.subscription.findUniqueOrThrow({ where: { id: fresh.subscriptionId } })).institutionId, status: { in: ["PENDING", "ACTIVE", "PAST_DUE", "EXPIRED"] } } });
    expect(live).toBe(1);
  });

  it("fatura vencida de plano PENDING não conta como pagamento em atraso", async () => {
    const before = (await getPendingCounts(new Date())).pastDue;
    const r = await startSignup(form({ billing: "ANNUAL" }), "10.0.1.43");
    await prisma.invoice.update({ where: { id: r.invoiceId! }, data: { dueAt: new Date(Date.now() - 86_400_000) } });
    expect((await getPendingCounts(new Date())).pastDue).toBe(before);
    await prisma.subscription.update({ where: { id: r.subscriptionId }, data: { status: "ACTIVE" } });
    expect((await getPendingCounts(new Date())).pastDue).toBe(before + 1);
  });

  it("lembrete de renovação de plano faturado não diz que o plano expira", async () => {
    const { sendRenewalReminder } = await import("@/lib/plano/emails");
    await sendRenewalReminder("a@exemplo.com", "Ana", { tierName: "Essencial", amountCents: 1000, dueAt: new Date(), invoiced: true });
    await sendRenewalReminder("a@exemplo.com", "Ana", { tierName: "Essencial", amountCents: 1000, dueAt: new Date(), invoiced: false });
    const [invoiced, card] = sendEmail.mock.calls.slice(-2).map((c) => c[0].text as string);
    expect(invoiced).not.toContain("expira");
    expect(card).toContain("expira");
  });

  it("segunda aprovação em fatura já paga mantém o primeiro paymentId e pede estorno", async () => {
    const r = await startSignup(form({ billing: "ANNUAL" }), "10.0.1.42");
    await applyInvoicePayment(r.invoiceId!, { id: "pay-first", status: "approved" });
    await applyInvoicePayment(r.invoiceId!, { id: "pay-second", status: "approved" });
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: r.invoiceId! } });
    expect(inv.paymentId).toBe("pay-first");
    const reviews = await prisma.subscriptionEvent.findMany({ where: { subscriptionId: r.subscriptionId, type: "manual-review" } });
    expect(reviews.some((e) => e.message.includes("pay-second") && e.message.includes("duplicidade"))).toBe(true);
  });

  it("faixa inexistente ou inativa: tier-unavailable", async () => {
    await rejectsWith(startSignup(form({ tierSlug: "nao-existe" }), "10.0.1.9"), "tier-unavailable");
  });

  it("mudar o preço da faixa depois de assinar não muda o preço da assinatura", async () => {
    const { subscriptionId } = await startSignup(form(), "10.0.1.10");
    await prisma.planTier.update({ where: { slug: essencialSlug }, data: { monthlyCents: 99000, name: "Outro" } });
    try {
      const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
      expect(sub.priceCents).toBe(39000);
      expect(sub.tierName).toBe("Essencial");
    } finally {
      await prisma.planTier.update({ where: { slug: essencialSlug }, data: { monthlyCents: 39000, name: "Essencial" } });
    }
  });
});

describe("assinatura anual e faturas", () => {
  async function annual() {
    const r = await startSignup(form({ billing: "ANNUAL" }), "10.0.2.1");
    return { ...r, invoiceId: r.invoiceId! };
  }

  it("cria a fatura do primeiro ano; pagamento aprovado repetido ativa uma vez e envia um e-mail", async () => {
    const { subscriptionId, invoiceId } = await annual();
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(inv.amountCents).toBe(390000);
    expect(inv.status).toBe("OPEN");
    expect(Math.round((inv.dueAt.getTime() - inv.createdAt.getTime()) / 86_400_000)).toBe(3);
    await rejectsWith(payMonthly(subscriptionId, "ok"), "not-payable");

    await applyInvoicePayment(invoiceId, { id: "pay-1", status: "approved" });
    await applyInvoicePayment(invoiceId, { id: "pay-1", status: "approved" });
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    expect(sub.status).toBe("ACTIVE");
    expect(sub.minTermEndsAt).toBeNull();
    expect(Math.round((sub.currentPeriodEnd!.getTime() - sub.startedAt!.getTime()) / 86_400_000)).toBeGreaterThanOrEqual(365);
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(paid.status).toBe("PAID");
    expect(paid.paidAt).not.toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("Pix: gera QR e fica aberta; notificação pendente não altera a fatura", async () => {
    const { invoiceId } = await annual();
    const r = await payInvoice(invoiceId, "PIX");
    expect(r.status).toBe("OPEN");
    expect(r.paymentStatus).toBe("pending");
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(inv.pixQrCode).toBeTruthy();
    expect(inv.paymentId).toMatch(/^fake-/);
  });

  it("cartão aprovado: fatura paga e assinatura ativa; parcelas acima do máximo são recusadas", async () => {
    const { subscriptionId, invoiceId } = await annual();
    await rejectsWith(payInvoice(invoiceId, "CARD", { token: "ok", installments: 11, paymentMethodId: "visa" }), "not-payable");
    const r = await payInvoice(invoiceId, "CARD", { token: "ok", installments: 3, paymentMethodId: "visa" });
    expect(r.status).toBe("PAID");
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } })).status).toBe("ACTIVE");
    await rejectsWith(payInvoice(invoiceId, "PIX"), "not-payable");
  });

  it("cartão recusado: continua aberta com mensagem; nova tentativa funciona", async () => {
    const { invoiceId } = await annual();
    const bad = await payInvoice(invoiceId, "CARD", { token: "recusar", installments: 1, paymentMethodId: "visa" });
    expect(bad.status).toBe("OPEN");
    expect(bad.message).toBeTruthy();
    const good = await payInvoice(invoiceId, "CARD", { token: "ok", installments: 1, paymentMethodId: "visa" });
    expect(good.status).toBe("PAID");
  });

  it("fatura de renovação paga: período avança e EXPIRED volta para ACTIVE; nunca anda para trás", async () => {
    const { subscriptionId, invoiceId } = await annual();
    await applyInvoicePayment(invoiceId, { id: "pay-r0", status: "approved" });
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    const end = sub.currentPeriodEnd!;
    await prisma.subscription.update({ where: { id: subscriptionId }, data: { status: "EXPIRED" } });
    const next = new Date(end.getTime() + 365 * 86_400_000);
    const renewal = await prisma.invoice.create({ data: { subscriptionId, amountCents: 390000, periodStart: end, periodEnd: next, dueAt: end } });
    await applyInvoicePayment(renewal.id, { id: "pay-r1", status: "approved" });
    const after = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    expect(after.status).toBe("ACTIVE");
    expect(after.currentPeriodEnd!.getTime()).toBe(next.getTime());
    const older = await prisma.invoice.create({ data: { subscriptionId, amountCents: 390000, periodStart: sub.startedAt!, periodEnd: end, dueAt: end } });
    await applyInvoicePayment(older.id, { id: "pay-r2", status: "approved" });
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } })).currentPeriodEnd!.getTime()).toBe(next.getTime());
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("assinatura cancelada não volta a ACTIVE por pagamento", async () => {
    const { subscriptionId, invoiceId } = await annual();
    await prisma.subscription.update({ where: { id: subscriptionId }, data: { status: "CANCELED" } });
    await applyInvoicePayment(invoiceId, { id: "pay-c1", status: "approved" });
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } })).status).toBe("CANCELED");
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
