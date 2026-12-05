import { describe, expect, it } from "vitest";
import { buildGoogleFeed, type FeedProduct } from "@/lib/feeds/google";

const settings = { quoteThresholdCents: 5_000_000, salesEnabled: true };
const base: FeedProduct = {
  id: "p1",
  sku: "SM-0001",
  slug: "torso-24-partes",
  name: "Torso bissexual 85 cm <24 partes> & órgãos",
  shortDescription: null,
  description: "Modelo em PVC.\nCom base.",
  priceCents: 123456,
  availability: "IN_STOCK",
  leadTimeDays: null,
  quoteOnly: false,
  active: true,
  category: { name: "Músculos e torsos", parent: { name: "Modelos anatômicos" } },
  images: [{ url: "/fotos/SM-0001/1.webp" }, { url: "/fotos/SM-0001/2.webp" }],
};

describe("feed do Google Shopping (listagens gratuitas)", () => {
  const now = new Date("2026-12-05T12:00:00Z");

  it("gera um item com preço em BRL, link e fotos absolutos e texto escapado", () => {
    const xml = buildGoogleFeed([base], settings, "https://simumed.com.br", now);
    expect(xml).toContain('xmlns:g="http://base.google.com/ns/1.0"');
    expect(xml).toContain("<g:id>SM-0001</g:id>");
    expect(xml).toContain("<g:price>1234.56 BRL</g:price>");
    expect(xml).toContain("<link>https://simumed.com.br/produtos/torso-24-partes</link>");
    expect(xml).toContain("<g:image_link>https://simumed.com.br/fotos/SM-0001/1.webp</g:image_link>");
    expect(xml).toContain("<g:additional_image_link>https://simumed.com.br/fotos/SM-0001/2.webp</g:additional_image_link>");
    expect(xml).toContain("Torso bissexual 85 cm &lt;24 partes&gt; &amp; órgãos");
    expect(xml).toContain("<g:availability>in_stock</g:availability>");
    expect(xml).toContain("<g:condition>new</g:condition>");
    expect(xml).toContain("<g:product_type>Modelos anatômicos &gt; Músculos e torsos</g:product_type>");
  });

  it("sob encomenda vira backorder com data prevista", () => {
    const xml = buildGoogleFeed([{ ...base, availability: "ON_ORDER", leadTimeDays: 60 }], settings, "https://simumed.com.br", now);
    expect(xml).toContain("<g:availability>backorder</g:availability>");
    expect(xml).toContain("<g:availability_date>2027-02-03T12:00:00.000Z</g:availability_date>");
  });

  it("deixa de fora o que não dá para comprar no site ou não tem foto", () => {
    const items = [
      { ...base, sku: "SEM-FOTO", images: [] },
      { ...base, sku: "ORCAMENTO", quoteOnly: true },
      { ...base, sku: "CARO", priceCents: 9_000_000 },
      { ...base, sku: "INATIVO", active: false },
      { ...base, sku: "SEM-PRECO", priceCents: 0 },
    ];
    const xml = buildGoogleFeed(items, settings, "https://simumed.com.br", now);
    expect(xml).not.toContain("<item>");
    expect(buildGoogleFeed([base], { ...settings, salesEnabled: false }, "https://simumed.com.br", now)).not.toContain("<item>");
  });
});
