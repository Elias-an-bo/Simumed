import { NextResponse, type NextRequest } from "next/server";
import { listProducts } from "@/lib/catalog/queries";
import { sellability } from "@/lib/catalog/sellability";
import { formatBRL } from "@/lib/money";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";
import { getSettings } from "@/lib/settings";

/** Busca do assistente do site: só dados públicos do catálogo. */
export async function GET(req: NextRequest) {
  if (!rateLimit(`assistente:${clientIp(req.headers)}`, 40, 60_000)) {
    return NextResponse.json({ error: "Muitas buscas seguidas. Aguarde um minuto." }, { status: 429 });
  }
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120);
  if (!q) return NextResponse.json({ items: [], total: 0 });
  const [settings, result] = await Promise.all([getSettings(), listProducts({ q, perPage: 4 })]);
  const items = result.items.map((p) => {
    const sell = sellability(p, settings);
    return {
      name: p.name,
      href: `/produtos/${p.slug}`,
      image: p.images[0]?.url ?? null,
      price: sell.mode === "buy" ? formatBRL(p.priceCents) : null,
      note: sell.mode === "buy" ? (p.availability === "IN_STOCK" ? "Pronta entrega" : "Sob encomenda") : "Sob orçamento",
    };
  });
  return NextResponse.json({ items, total: result.total, more: `/produtos?q=${encodeURIComponent(q)}` }, { headers: { "Cache-Control": "no-store" } });
}
