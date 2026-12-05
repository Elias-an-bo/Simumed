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

export function buildCsp({ dev }: { dev: boolean }): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), "https://sdk.mercadopago.com", ...MP],
    "style-src": ["'self'", "'unsafe-inline'", ...MP],
    "img-src": ["'self'", "data:", "blob:", ...MP],
    "font-src": ["'self'", "data:", ...MP],
    "connect-src": ["'self'", "https://api.mercadopago.com", "https://viacep.com.br", ...MP, ...(dev ? ["ws:"] : [])],
    "frame-src": ["'self'", ...MP],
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
