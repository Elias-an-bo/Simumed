import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";

const deferred: Array<() => Promise<void> | void> = [];
const sent = vi.fn();
vi.mock("next/server", () => ({ after: (fn: () => Promise<void> | void) => void deferred.push(fn) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": `10.0.0.${randomInt(250)}` }) }));
vi.mock("@/lib/plano/emails", () => ({ sendLoginLink: (...a: unknown[]) => sent(...a) }));

import { requestLoginLinkAction } from "@/lib/escola/auth-actions";

let institutionId: string;
let email: string;
const form = (e: string) => {
  const fd = new FormData();
  fd.set("email", e);
  return fd;
};

beforeAll(async () => {
  const cnpj = Array.from({ length: 14 }, () => randomInt(10)).join("");
  const inst = await prisma.institution.create({
    data: { name: "Escola T", legalName: "Escola T LTDA", cnpj, cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  institutionId = inst.id;
  email = `req-${Math.random().toString(36).slice(2)}@exemplo.com`;
  await prisma.clientUser.create({ data: { institutionId, name: "Ana", email, role: "OWNER" } });
});
let tierId: string;
beforeAll(async () => {
  tierId = (await prisma.planTier.create({ data: { slug: `t-${Math.random().toString(36).slice(2)}`, name: "T", equipmentLimit: 5, monthlyCents: 1000, annualCents: 10000, partsDiscountPercent: 5, position: 99 } })).id;
});
afterAll(async () => {
  await prisma.subscription.deleteMany({ where: { institutionId } });
  await prisma.institution.delete({ where: { id: institutionId } });
  await prisma.planTier.delete({ where: { id: tierId } });
});
beforeEach(() => {
  deferred.length = 0;
  sent.mockReset();
  sent.mockResolvedValue(true);
});

const subData = (status: "PENDING" | "ACTIVE") => ({
  accessToken: Math.random().toString(36).slice(2) + Date.now(),
  institutionId, tierId, tierName: "T", priceCents: 1000, equipmentLimit: 5, revisionsPerYear: 2, partsDiscountPercent: 5,
  billing: "MONTHLY_CARD" as const, status, graceDays: 5, minMonths: 12, termsVersion: "v1", termsAcceptedAt: new Date(),
});

describe("requestLoginLinkAction", () => {
  it("resposta idêntica para qualquer e-mail; token e envio só dentro de after()", async () => {
    const idle = { status: "idle" } as const;
    const unknown = await requestLoginLinkAction(idle, form("ninguem@exemplo.com"));
    expect(unknown.status).toBe("sent");

    // só assinatura PENDING: nada agendado
    await prisma.subscription.create({ data: subData("PENDING") });
    expect(await requestLoginLinkAction(idle, form(email))).toEqual(unknown);
    expect(deferred).toHaveLength(0);

    // assinatura ativa: mesma resposta; o trabalho fica agendado e ainda não rodou
    await prisma.subscription.create({ data: subData("ACTIVE") });
    expect(await requestLoginLinkAction(idle, form(email))).toEqual(unknown);
    expect(deferred).toHaveLength(1);
    expect(sent).not.toHaveBeenCalled();
    expect(await prisma.loginToken.count({ where: { user: { email } } })).toBe(0);

    await deferred[0]();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(await prisma.loginToken.count({ where: { user: { email } } })).toBe(1);
  });

  it("falha no envio não vaza para a resposta", async () => {
    sent.mockRejectedValue(new Error("smtp fora"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await requestLoginLinkAction({ status: "idle" }, form(email))).status).toBe("sent");
    await expect(deferred[0]()).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
