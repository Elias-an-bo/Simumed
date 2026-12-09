import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    subscription: { findUnique: vi.fn().mockRejectedValue(new Error("falha de conexão")) },
    invoice: { findUnique: vi.fn().mockRejectedValue(new Error("falha de conexão")) },
  },
}));
vi.mock("@/lib/escola/session", () => ({ getSchoolSession: vi.fn() }));

import { handleInvoicePay, handleSignup } from "@/lib/plano/actions";

describe("rotas do plano: erro inesperado", () => {
  let spy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.stubEnv("PAYMENT_PROVIDER", "fake");
    vi.stubEnv("NODE_ENV", "test");
    spy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    spy.mockRestore();
  });

  it("assinar (cartão): consulta que falha vira 500 genérico e só a mensagem é logada", async () => {
    const r = await handleSignup({ step: "cartao", subscriptionId: "s1", accessToken: "t", token: "x" }, new Headers({ "x-real-ip": "10.0.0.1" }));
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: "Não foi possível concluir agora. Tente novamente em instantes." });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0].every((a: unknown) => typeof a === "string")).toBe(true);
    expect(spy.mock.calls[0].join(" ")).toContain("falha de conexão");
  });

  it("fatura: consulta que falha vira 500 genérico", async () => {
    const r = await handleInvoicePay({ invoiceId: "i1", method: "PIX" }, new Headers({ "x-real-ip": "10.0.0.2" }));
    expect(r.status).toBe(500);
    expect(r.body.error).toMatch(/Tente novamente/);
    expect(spy.mock.calls[0].every((a: unknown) => typeof a === "string")).toBe(true);
  });
});
