import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MercadoPagoProvider } from "@/lib/payments/mercado-pago";
import { FakePaymentProvider } from "@/lib/payments/fake";
import type { PaymentOrder, SubscriptionRequest } from "@/lib/payments/types";

const TOKEN = "tok_secret_123";
const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url: url as string, init: init as RequestInit & { headers: Record<string, string> } };
}

const req: SubscriptionRequest = {
  subscriptionId: "sub1",
  reason: "Plano de manutenção",
  amountCents: 39000,
  payerEmail: "cliente@example.com",
  cardToken: TOKEN,
  backUrl: "https://loja.example.com/conta",
};

const order: PaymentOrder = {
  id: "ord1",
  number: 7,
  totalCents: 12345,
  customerName: "Maria Silva",
  customerEmail: "m@example.com",
  customerDocument: "123.456.789-09",
  cep: "01001000",
  street: "Rua A",
  streetNumber: "1",
  district: "Centro",
  city: "São Paulo",
  state: "SP",
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("MercadoPagoProvider assinatura", () => {
  const mp = new MercadoPagoProvider("access", null);

  it("createSubscription envia o corpo esperado e a chave de idempotência", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(201, { id: "pre1", status: "authorized", external_reference: "sub1", next_payment_date: "2027-01-09T10:00:00.000-03:00" }),
    );
    const sub = await mp.createSubscription(req, 2);
    const { url, init } = lastCall();
    expect(url).toBe("https://api.mercadopago.com/preapproval");
    expect(init.method).toBe("POST");
    expect(init.headers["x-idempotency-key"]).toBe("sub1-assinatura-2");
    expect(JSON.parse(init.body as string)).toEqual({
      reason: "Plano de manutenção",
      external_reference: "sub1",
      payer_email: "cliente@example.com",
      card_token_id: TOKEN,
      auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: 390, currency_id: "BRL" },
      back_url: "https://loja.example.com/conta",
      status: "authorized",
    });
    expect(sub).toEqual({
      id: "pre1",
      status: "authorized",
      externalReference: "sub1",
      nextPaymentDate: new Date("2027-01-09T10:00:00.000-03:00"),
    });
  });

  it("erro do MP não vaza o token", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, { message: `invalid card_token_id ${TOKEN}`, error: "bad_request", cause: [{ code: 1, description: TOKEN }], card_token_id: TOKEN }),
    );
    const err = (await mp.createSubscription(req, 1).then(() => null, (e) => e)) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain("400");
    expect(err.message).not.toContain(TOKEN);
  });

  it("updateSubscriptionCard também não vaza o token", async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { message: `bad ${TOKEN}` }));
    const err = (await mp.updateSubscriptionCard("pre1", TOKEN).then(() => null, (e) => e)) as Error;
    expect(err.message).not.toContain(TOKEN);
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ card_token_id: TOKEN });
    expect(lastCall().init.method).toBe("PUT");
  });

  it("getSubscription lê o preapproval", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: "pre1", status: "paused", external_reference: null }));
    const sub = await mp.getSubscription("pre1");
    expect(lastCall().url).toBe("https://api.mercadopago.com/preapproval/pre1");
    expect(sub).toEqual({ id: "pre1", status: "paused", externalReference: null, nextPaymentDate: null });
  });

  it("cancelSubscription faz PUT com status cancelled", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: "pre1", status: "cancelled" }));
    await mp.cancelSubscription("pre1");
    const { url, init } = lastCall();
    expect(url).toBe("https://api.mercadopago.com/preapproval/pre1");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ status: "cancelled" });
  });

  it("getAuthorizedPayment converte reais em centavos", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        id: 99,
        preapproval_id: "pre1",
        status: "processed",
        transaction_amount: 390.1,
        debit_date: "2027-01-09T10:00:00.000-03:00",
        payment: { id: 555, status: "approved", status_detail: "accredited" },
      }),
    );
    const ap = await mp.getAuthorizedPayment("99");
    expect(lastCall().url).toBe("https://api.mercadopago.com/authorized_payments/99");
    expect(ap).toEqual({
      id: "99",
      preapprovalId: "pre1",
      status: "processed",
      paymentId: "555",
      paymentStatus: "approved",
      amountCents: 39010,
      debitDate: new Date("2027-01-09T10:00:00.000-03:00"),
    });
  });

  it("getAuthorizedPayment sem pagamento", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { id: 99, preapproval_id: "pre1", status: "scheduled", transaction_amount: 390, payment: null }),
    );
    const ap = await mp.getAuthorizedPayment("99");
    expect(ap.paymentId).toBeNull();
    expect(ap.paymentStatus).toBeNull();
    expect(ap.debitDate).toBeNull();
  });
});

describe("MercadoPagoProvider pagamento avulso", () => {
  const mp = new MercadoPagoProvider("access", null);

  it("usa descrição e external_reference informados", async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { id: 1, status: "pending" }));
    await mp.createPayment({ ...order, description: "Fatura de manutenção", externalReference: "fatura:abc" }, "PIX");
    const body = JSON.parse(lastCall().init.body as string);
    expect(body.description).toBe("Fatura de manutenção");
    expect(body.external_reference).toBe("fatura:abc");
  });

  it("sem os campos novos o corpo continua igual", async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { id: 1, status: "pending" }));
    await mp.createPayment(order, "PIX");
    const body = JSON.parse(lastCall().init.body as string);
    expect(body.description).toBe("Pedido 7 — Simumed");
    expect(body.external_reference).toBe("ord1");
    expect(Object.keys(body)).toEqual([
      "transaction_amount",
      "description",
      "external_reference",
      "statement_descriptor",
      "payment_method_id",
      "date_of_expiration",
      "payer",
    ]);
  });
});

describe("FakePaymentProvider assinatura", () => {
  const fake = new FakePaymentProvider();

  it("recusa com token recusar", async () => {
    const sub = await fake.createSubscription({ ...req, cardToken: "recusar" }, 1);
    expect(sub.status).toBe("rejected");
  });

  it("autoriza os demais", async () => {
    const sub = await fake.createSubscription(req, 1);
    expect(sub.status).toBe("authorized");
    expect(sub.id).toMatch(/^fake-sub-/);
    expect(sub.externalReference).toBe("sub1");
    expect((await fake.getSubscription(sub.id)).status).toBe("authorized");
    await fake.cancelSubscription(sub.id);
    await fake.updateSubscriptionCard(sub.id, "tok");
  });

  it("getAuthorizedPayment aprovado", async () => {
    const ap = await fake.getAuthorizedPayment("abc");
    expect(ap).toMatchObject({ id: "abc", preapprovalId: "abc", status: "processed", paymentId: "fake-pay-abc", paymentStatus: "approved" });
  });
});
