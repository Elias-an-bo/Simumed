type Env = Record<string, string | undefined>;

const isProduction = (env: Env) => env.NODE_ENV === "production" && env.ALLOW_FAKE_PROVIDERS !== "1";

/** Pagamento online pronto? Pagamento de teste ("fake") nunca vale no site publicado. */
export function paymentsConfigured(env: Env = process.env): boolean {
  if (env.PAYMENT_PROVIDER === "mercadopago") return !!env.MERCADOPAGO_ACCESS_TOKEN;
  return env.PAYMENT_PROVIDER === "fake" && !isProduction(env);
}

/** Cálculo de frete pronto? Frete de teste nunca vale no site publicado. */
export function shippingConfigured(env: Env = process.env): boolean {
  if (env.SHIPPING_PROVIDER === "melhorenvio") return !!env.MELHORENVIO_TOKEN;
  return env.SHIPPING_PROVIDER === "fake" && !isProduction(env);
}

/** Sem pagamento e frete reais, a loja funciona como catálogo com "Solicitar orçamento". */
export function onlineSalesEnabled(env: Env = process.env): boolean {
  return paymentsConfigured(env) && shippingConfigured(env);
}
