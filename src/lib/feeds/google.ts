import { sellability } from "@/lib/catalog/sellability";
import { googleAvailability } from "@/lib/feeds/availability";

/** Produto como o feed precisa (subconjunto do produto público). */
export type FeedProduct = {
  id: string;
  sku: string;
  slug: string;
  name: string;
  shortDescription: string | null;
  description: string | null;
  priceCents: number;
  availability: "IN_STOCK" | "ON_ORDER" | "ON_REQUEST";
  leadTimeDays: number | null;
  quoteOnly: boolean;
  active: boolean;
  category: { name: string; parent: { name: string } | null };
  images: { url: string }[];
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tag = (name: string, value: string) => `<${name}>${esc(value)}</${name}>`;
const abs = (site: string, url: string) => (/^https?:\/\//.test(url) ? url : `${site}${url.startsWith("/") ? "" : "/"}${url}`);

/**
 * Feed RSS 2.0 para as listagens gratuitas do Google Shopping (Merchant Center).
 * Só entra o que pode ser comprado no site, com preço e foto.
 */
export function buildGoogleFeed(
  products: FeedProduct[],
  settings: { quoteThresholdCents: number; salesEnabled?: boolean },
  siteUrl: string,
  now = new Date(),
): string {
  const site = siteUrl.replace(/\/$/, "");
  const items = products
    .filter((p) => p.images.length > 0 && sellability(p, settings).mode === "buy")
    .map((p) => {
      const text = (p.shortDescription || p.description || p.name).replace(/\s+/g, " ").trim().slice(0, 4900);
      const type = p.category.parent ? `${p.category.parent.name} > ${p.category.name}` : p.category.name;
      const lines = [
        tag("g:id", p.sku),
        tag("title", p.name.slice(0, 150)),
        tag("description", text),
        tag("link", `${site}/produtos/${p.slug}`),
        tag("g:image_link", abs(site, p.images[0].url)),
        ...p.images.slice(1, 10).map((i) => tag("g:additional_image_link", abs(site, i.url))),
        tag("g:price", `${(p.priceCents / 100).toFixed(2)} BRL`),
        tag("g:condition", "new"),
        tag("g:brand", "Simumed"),
        tag("g:identifier_exists", "no"),
        tag("g:product_type", type),
      ];
      lines.push(tag("g:availability", googleAvailability(p.availability)));
      if (p.availability !== "IN_STOCK") {
        const days = p.leadTimeDays ?? 30;
        lines.push(tag("g:availability_date", new Date(now.getTime() + days * 86_400_000).toISOString()));
      }
      return `<item>\n${lines.map((l) => `  ${l}`).join("\n")}\n</item>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>Simumed</title>
<link>${esc(site)}</link>
<description>Simuladores, modelos anatômicos e microscópios para o ensino em saúde</description>
${items.join("\n")}
</channel>
</rss>
`;
}
