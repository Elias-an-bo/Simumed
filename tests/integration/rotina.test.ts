import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { isValidCNPJ } from "@/lib/documents";
import { FakePaymentProvider } from "@/lib/payments/fake";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
const sendEmail = vi.fn();
vi.mock("@/lib/email/send", async (orig) => ({ ...(await orig<typeof import("@/lib/email/send")>()), sendEmail: (...a: unknown[]) => sendEmail(...a) }));

import { applyInvoicePayment } from "@/lib/plano/faturas";
import { addMonths } from "@/lib/plano/regras";
import { runDailyRoutine } from "@/lib/plano/rotina";
import { POST } from "@/app/api/interno/rotina/route";

const DAY = 86_400_000;
const tag = Math.random().toString(36).slice(2, 8);
const cnpjs: string[] = [];
const emailsUsed: string[] = [];
let tierId: string;
let seq = 0;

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

/** Instituição + dono + assinatura, direto no banco. */
async function makeSub(over: { billing?: "ANNUAL" | "INVOICED" | "MONTHLY_CARD"; status?: "PENDING" | "ACTIVE" | "PAST_DUE" | "EXPIRED"; end?: Date; createdAt?: Date; preapproval?: string; priceCents?: number }) {
  seq++;
  const email = `dono-${tag}-${seq}@exemplo.com`;
  emailsUsed.push(email);
  const inst = await prisma.institution.create({
    data: { name: `Escola ${tag}${seq}`, legalName: "Escola LTDA", cnpj: newCnpj(), cep: "01310100", street: "Rua A", streetNumber: "1", district: "Centro", city: "São Paulo", state: "SP", phone: "11987654321" },
  });
  const user = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Maria Souza", email, role: "OWNER" } });
  const status = over.status ?? "ACTIVE";
  const end = over.end ?? null;
  const sub = await prisma.subscription.create({
    data: {
      accessToken: `tok-${tag}-${seq}`,
      institutionId: inst.id,
      tierId,
      tierName: "Essencial",
      priceCents: over.priceCents ?? 390000,
      equipmentLimit: 5,
      revisionsPerYear: 2,
      partsDiscountPercent: 15,
      billing: over.billing ?? "ANNUAL",
      status,
      mpPreapprovalId: over.preapproval ?? null,
      graceDays: 30,
      minMonths: 6,
      startedAt: status === "PENDING" ? null : new Date(Date.now() - 300 * DAY),
      currentPeriodStart: end ? addMonths(end, -12) : null,
      currentPeriodEnd: end,
      termsVersion: "v1",
      termsAcceptedAt: new Date(),
      termsAcceptedById: user.id,
      ...(over.createdAt ? { createdAt: over.createdAt } : {}),
    },
  });
  return { sub, email, institutionId: inst.id };
}

const mailsTo = (to: string) => sendEmail.mock.calls.map((c) => c[0] as { to: string; subject: string; html: string; text?: string }).filter((m) => m.to === to);
const invoicesOf = (subscriptionId: string) => prisma.invoice.findMany({ where: { subscriptionId }, orderBy: { createdAt: "asc" } });
const statusOf = async (id: string) => (await prisma.subscription.findUniqueOrThrow({ where: { id } })).status;

beforeAll(async () => {
  const t = await prisma.planTier.create({ data: { slug: `rotina-${tag}`, name: "Essencial", equipmentLimit: 5, monthlyCents: 39000, annualCents: 390000, partsDiscountPercent: 15, position: 91 } });
  tierId = t.id;
});

afterAll(async () => {
  const insts = await prisma.institution.findMany({ where: { cnpj: { in: cnpjs } }, select: { id: true } });
  const ids = insts.map((i) => i.id);
  await prisma.subscription.deleteMany({ where: { institutionId: { in: ids } } });
  await prisma.institution.deleteMany({ where: { id: { in: ids } } });
  await prisma.planTier.deleteMany({ where: { id: tierId } });
  await prisma.routineRun.deleteMany({});
});

beforeEach(async () => {
  vi.restoreAllMocks();
  sendEmail.mockReset();
  sendEmail.mockResolvedValue(true);
  delete process.env.STORE_NOTIFY_EMAIL;
  await prisma.routineRun.deleteMany({});
});

describe("renovação anual", () => {
  it("fim em 30 dias: uma fatura e um e-mail ao dono; repetir no mesmo dia não cria nada", async () => {
    const now = new Date();
    const end = new Date(now.getTime() + 30 * DAY);
    const { sub, email } = await makeSub({ end });

    const r1 = await runDailyRoutine(now);
    expect(r1.renewalInvoices).toBeGreaterThanOrEqual(1);
    const invs = await invoicesOf(sub.id);
    expect(invs).toHaveLength(1);
    expect(invs[0]).toMatchObject({ amountCents: 390000, status: "OPEN" });
    expect(invs[0].periodStart.getTime()).toBe(end.getTime());
    expect(invs[0].periodEnd.getTime()).toBe(addMonths(end, 12).getTime());
    expect(invs[0].dueAt.getTime()).toBe(end.getTime());
    const mails = mailsTo(email);
    expect(mails).toHaveLength(1);
    expect(mails[0].html).toContain("/area-da-escola/pagamentos");

    const r2 = await runDailyRoutine(now);
    expect(await invoicesOf(sub.id)).toHaveLength(1);
    expect(mailsTo(email)).toHaveLength(1);
    expect(r2.renewalInvoices).toBe(0);
  });

  it("faturado também recebe a fatura, com aviso de que a Simumed envia os documentos", async () => {
    const now = new Date();
    const { sub, email } = await makeSub({ billing: "INVOICED", end: new Date(now.getTime() + 20 * DAY), priceCents: 500000 });
    await runDailyRoutine(now);
    const invs = await invoicesOf(sub.id);
    expect(invs).toHaveLength(1);
    expect(invs[0].amountCents).toBe(500000);
    expect(mailsTo(email)[0].html).toMatch(/documentos de cobrança/);
  });

  it("mensal no cartão é ignorada", async () => {
    const now = new Date();
    const { sub, email } = await makeSub({ billing: "MONTHLY_CARD", end: new Date(now.getTime() + 5 * DAY) });
    await runDailyRoutine(now);
    expect(await invoicesOf(sub.id)).toHaveLength(0);
    expect(mailsTo(email)).toHaveLength(0);
  });

  it("7 dias antes: lembrete uma única vez", async () => {
    const t0 = new Date();
    const end = new Date(t0.getTime() + 30 * DAY);
    const { sub, email } = await makeSub({ end });
    await runDailyRoutine(t0); // fatura
    expect(mailsTo(email)).toHaveLength(1);

    const t7 = new Date(end.getTime() - 7 * DAY);
    await runDailyRoutine(t7);
    const after = mailsTo(email);
    expect(after).toHaveLength(2);
    expect(after[1].subject).toMatch(/Lembrete/);
    await runDailyRoutine(t7);
    await runDailyRoutine(new Date(end.getTime() - 3 * DAY));
    expect(mailsTo(email)).toHaveLength(2);
    expect(await invoicesOf(sub.id)).toHaveLength(1);
  });

  it("16 dias depois sem pagar vira EXPIRED; pagar a fatura de renovação reativa com o período novo", async () => {
    const t0 = new Date();
    const end = new Date(t0.getTime() + 30 * DAY);
    const { sub } = await makeSub({ end });
    await runDailyRoutine(t0);
    const [inv] = await invoicesOf(sub.id);

    const r = await runDailyRoutine(new Date(end.getTime() + 16 * DAY));
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect(await statusOf(sub.id)).toBe("EXPIRED");

    await applyInvoicePayment(inv.id, { id: `pay-${tag}`, status: "approved" });
    const fresh = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(fresh.status).toBe("ACTIVE");
    expect(fresh.currentPeriodEnd!.getTime()).toBe(addMonths(end, 12).getTime());
  });

  it("renovação paga depois da leitura da rotina: não expira com o retrato antigo", async () => {
    const t0 = new Date();
    const end = new Date(t0.getTime() + 30 * DAY);
    const { sub } = await makeSub({ end });
    await runDailyRoutine(t0);
    const [inv] = await invoicesOf(sub.id);

    // a rotina lê as assinaturas (retrato antigo); o pagamento chega antes de ela agir
    const original = prisma.subscription.findMany.bind(prisma.subscription) as (a: unknown) => Promise<unknown>;
    vi.spyOn(prisma.subscription, "findMany").mockImplementation(((args: { where?: { billing?: unknown } }) =>
      original(args).then(async (rows) => {
        if (args?.where?.billing) await applyInvoicePayment(inv.id, { id: `race-${tag}`, status: "approved" });
        return rows;
      })) as never);
    await runDailyRoutine(new Date(end.getTime() + 16 * DAY));
    vi.restoreAllMocks();

    const fresh = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(fresh.status).toBe("ACTIVE");
    expect(fresh.currentPeriodEnd!.getTime()).toBe(addMonths(end, 12).getTime());
  });

  it("pagamento que leu ACTIVE antes de a rotina expirar: o pagamento prevalece", async () => {
    const t0 = new Date();
    const end = new Date(t0.getTime() + 30 * DAY);
    const { sub } = await makeSub({ end });
    await runDailyRoutine(t0);
    const [inv] = await invoicesOf(sub.id);
    // simula a rotina expirando a assinatura no meio do pagamento: o status lido pelo pagamento (ACTIVE) fica velho
    const original = prisma.$transaction.bind(prisma) as (fn: (tx: Record<string, unknown>) => Promise<unknown>, ...r: unknown[]) => Promise<unknown>;
    let done = false;
    vi.spyOn(prisma, "$transaction").mockImplementation(((fn: (tx: Record<string, unknown>) => Promise<unknown>, ...r: unknown[]) =>
      original(async (tx) => {
        // o pagamento já leu a fatura e a assinatura (ACTIVE) quando a rotina expira a assinatura por fora da transação
        const ev = tx.subscriptionEvent as { create: (a: unknown) => Promise<unknown> };
        const wrapped = { ...ev, create: async (a: unknown) => {
          if (!done) {
            done = true;
            await prisma.subscription.updateMany({ where: { id: sub.id }, data: { status: "EXPIRED" } });
          }
          return ev.create(a);
        } };
        return fn(new Proxy(tx, { get: (t, k) => (k === "subscriptionEvent" ? wrapped : t[k as string]) }));
      }, ...r)) as never);
    await applyInvoicePayment(inv.id, { id: `race2-${tag}`, status: "approved" });
    vi.restoreAllMocks();
    expect(await statusOf(sub.id)).toBe("ACTIVE");
  });

  it("faturado vencido não expira sozinho", async () => {
    const now = new Date();
    const { sub } = await makeSub({ billing: "INVOICED", end: new Date(now.getTime() - 100 * DAY) });
    await runDailyRoutine(now);
    expect(await statusOf(sub.id)).toBe("ACTIVE");
  });

  it("duas execuções simultâneas não criam duas faturas nem dois e-mails", async () => {
    const now = new Date();
    const { sub, email } = await makeSub({ end: new Date(now.getTime() + 25 * DAY) });
    await Promise.all([runDailyRoutine(now), runDailyRoutine(now), runDailyRoutine(now)]);
    expect(await invoicesOf(sub.id)).toHaveLength(1);
    expect(mailsTo(email)).toHaveLength(1);
  });
});

describe("assinaturas pendentes", () => {
  it("PENDING com 8 dias é cancelada (com a fatura aberta e o provedor); com 6 dias fica", async () => {
    const cancel = vi.spyOn(FakePaymentProvider.prototype, "cancelSubscription").mockResolvedValue(undefined);
    const now = new Date();
    const old = await makeSub({ status: "PENDING", createdAt: new Date(now.getTime() - 8 * DAY), preapproval: `pre-${tag}-old` });
    const inv = await prisma.invoice.create({ data: { subscriptionId: old.sub.id, amountCents: 1000, periodStart: now, periodEnd: addMonths(now, 12), dueAt: now } });
    const recent = await makeSub({ status: "PENDING", createdAt: new Date(now.getTime() - 6 * DAY), preapproval: `pre-${tag}-new` });

    const r = await runDailyRoutine(now);
    expect(r.pendingCanceled).toBeGreaterThanOrEqual(1);
    const o = await prisma.subscription.findUniqueOrThrow({ where: { id: old.sub.id } });
    expect(o.status).toBe("CANCELED");
    expect(o.canceledAt).not.toBeNull();
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("CANCELED");
    expect(await statusOf(recent.sub.id)).toBe("PENDING");
    expect(cancel).toHaveBeenCalledWith(`pre-${tag}-old`);
    expect(cancel).not.toHaveBeenCalledWith(`pre-${tag}-new`);
  });
});

describe("resumo ao dono", () => {
  it("manda um resumo por dia, mesmo rodando de novo", async () => {
    process.env.STORE_NOTIFY_EMAIL = `loja-${tag}@exemplo.com`;
    const now = new Date();
    await makeSub({ end: new Date(now.getTime() + 30 * DAY) });
    await runDailyRoutine(now);
    const summaries = () => mailsTo(`loja-${tag}@exemplo.com`);
    expect(summaries()).toHaveLength(1);
    expect(summaries()[0].html).toContain("/admin");

    await makeSub({ end: new Date(now.getTime() + 10 * DAY) });
    await runDailyRoutine(now);
    expect(summaries()).toHaveLength(1);
  });
});

describe("POST /api/interno/rotina", () => {
  const call = (auth?: string) => POST(new Request("http://localhost/api/interno/rotina", { method: "POST", headers: auth ? { authorization: auth } : {} }));

  it("sem ROTINA_SECRET configurada: 404", async () => {
    delete process.env.ROTINA_SECRET;
    expect((await call("Bearer qualquer")).status).toBe(404);
    process.env.ROTINA_SECRET = "";
    expect((await call("Bearer ")).status).toBe(404);
    delete process.env.ROTINA_SECRET;
  });

  it("segredo errado ou ausente: 401", async () => {
    process.env.ROTINA_SECRET = `segredo-${tag}`;
    try {
      expect((await call()).status).toBe(401);
      expect((await call("Bearer errado")).status).toBe(401);
      expect((await call(`segredo-${tag}`)).status).toBe(401);
      expect((await call(`Bearer segredo-${tag}x`)).status).toBe(401);
    } finally {
      delete process.env.ROTINA_SECRET;
    }
  });

  it("segredo certo: 200 com as contagens", async () => {
    process.env.ROTINA_SECRET = `segredo-${tag}`;
    try {
      const res = await call(`Bearer segredo-${tag}`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(["expired", "pendingCanceled", "reminders", "renewalInvoices"]);
    } finally {
      delete process.env.ROTINA_SECRET;
    }
  });
});
