import { afterEach, describe, expect, it, vi } from "vitest";
import { onlineSalesEnabled, paymentsConfigured, shippingConfigured } from "@/lib/store-mode";
import { sellability } from "@/lib/catalog/sellability";
import { getPaymentProvider } from "@/lib/payments";

describe("modo da loja", () => {
  it("pagamento real só com Mercado Pago e token", () => {
    expect(paymentsConfigured({ NODE_ENV: "production", PAYMENT_PROVIDER: "mercadopago", MERCADOPAGO_ACCESS_TOKEN: "x" })).toBe(true);
    expect(paymentsConfigured({ NODE_ENV: "production", PAYMENT_PROVIDER: "mercadopago" })).toBe(false);
    expect(paymentsConfigured({ NODE_ENV: "production" })).toBe(false);
  });
  it("pagamento de teste nunca vale no site publicado", () => {
    expect(paymentsConfigured({ NODE_ENV: "production", PAYMENT_PROVIDER: "fake" })).toBe(false);
    expect(paymentsConfigured({ NODE_ENV: "development", PAYMENT_PROVIDER: "fake" })).toBe(true);
  });
  it("frete real só com Melhor Envio e token; de teste só fora de produção", () => {
    expect(shippingConfigured({ NODE_ENV: "production", SHIPPING_PROVIDER: "melhorenvio", MELHORENVIO_TOKEN: "x" })).toBe(true);
    expect(shippingConfigured({ NODE_ENV: "production", SHIPPING_PROVIDER: "fake" })).toBe(false);
    expect(shippingConfigured({ NODE_ENV: "test", SHIPPING_PROVIDER: "fake" })).toBe(true);
  });
  it("venda online exige pagamento e frete configurados", () => {
    expect(onlineSalesEnabled({ NODE_ENV: "production", PAYMENT_PROVIDER: "mercadopago", MERCADOPAGO_ACCESS_TOKEN: "x" })).toBe(false);
    expect(
      onlineSalesEnabled({ NODE_ENV: "production", PAYMENT_PROVIDER: "mercadopago", MERCADOPAGO_ACCESS_TOKEN: "x", SHIPPING_PROVIDER: "melhorenvio", MELHORENVIO_TOKEN: "y" }),
    ).toBe(true);
  });
});

describe("sellability com vendas desligadas", () => {
  const p = { priceCents: 150_090, quoteOnly: false, active: true };
  it("produto com preço vira orçamento (motivo: vendas desligadas)", () => {
    expect(sellability(p, { quoteThresholdCents: 1_000_000, salesEnabled: false })).toEqual({ mode: "quote", reason: "sales-disabled" });
  });
  it("sem a opção, continua vendendo normalmente", () => {
    expect(sellability(p, { quoteThresholdCents: 1_000_000 })).toEqual({ mode: "buy" });
  });
  it("inativo continua indisponível", () => {
    expect(sellability({ ...p, active: false }, { quoteThresholdCents: 1_000_000, salesEnabled: false })).toEqual({ mode: "unavailable" });
  });
});

describe("getPaymentProvider", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("recusa pagamento de teste no site publicado", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PAYMENT_PROVIDER", "fake");
    expect(() => getPaymentProvider()).toThrow(/não configurado/);
  });
});
