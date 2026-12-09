/**
 * Content-Security-Policy da loja. Sem nonce para não perder as páginas estáticas/ISR (o Next exige
 * renderização dinâmica para nonce); por isso scripts inline continuam permitidos, mas só de domínios
 * conhecidos: o próprio site e o Mercado Pago (SDK, campos seguros do cartão e antifraude).
 */
const MP = [
  "https://*.mercadopago.com",
  "https://*.mercadopago.com.br",
  "https://*.mercadolibre.com",
  "https://*.mercadolivre.com.br",
  "https://*.mlstatic.com",
];

/**
 * `payment`: checkout e página do pedido. O Mercado Pago não publica a lista de domínios do antifraude
 * e do 3DS, então ali scripts/conexões/frames aceitam qualquer origem HTTPS (as demais travas continuam).
 */
export function buildCsp({ dev, payment = false }: { dev: boolean; payment?: boolean }): string {
  const ext = payment ? ["https:"] : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), "https://sdk.mercadopago.com", ...MP, ...ext],
    "style-src": ["'self'", "'unsafe-inline'", ...MP],
    "img-src": ["'self'", "data:", "blob:", ...MP, ...ext],
    "font-src": ["'self'", "data:", ...MP],
    "connect-src": ["'self'", "https://api.mercadopago.com", "https://viacep.com.br", ...MP, ...ext, ...(dev ? ["ws:"] : [])],
    "frame-src": ["'self'", ...MP, ...ext],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'self'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

/**
 * Páginas (e tudo o que há sob elas) que levam a CSP de pagamento. Todas as outras levam a CSP comum.
 * O `next.config.ts` monta as regras de cabeçalho a partir desta lista: cada caminho recebe uma única CSP
 * (duas no mesmo response se somariam e travariam o pagamento).
 */
export const PAYMENT_PATH_PREFIXES = [
  "/checkout",
  "/pedido",
  "/plano-de-manutencao/assinar",
  "/plano-de-manutencao/pronto",
  "/area-da-escola/pagamentos",
] as const;

/** Origens (sintaxe do `headers()` do Next) das páginas de pagamento: o próprio caminho e o que vem depois. */
export function paymentSources(): string[] {
  return PAYMENT_PATH_PREFIXES.flatMap((p) => [p, `${p}/:path*`]);
}

/** Origem (sintaxe do `headers()` do Next) de todas as páginas que NÃO são de pagamento. */
export function nonPaymentSource(): string {
  const alt = PAYMENT_PATH_PREFIXES.map((p) => p.slice(1)).join("|");
  return `/((?!(?:${alt})(?:/|$)).*)`;
}
