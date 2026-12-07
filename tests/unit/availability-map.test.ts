import { describe, expect, it } from "vitest";
import { googleAvailability, schemaAvailability } from "@/lib/feeds/availability";
import { buildGoogleFeed, type FeedProduct } from "@/lib/feeds/google";

/** Tabela do Google: schema.org InStock → in_stock, BackOrder → backorder, PreOrder → preorder. */
const SCHEMA_TO_GOOGLE: Record<string, string> = {
  "https://schema.org/InStock": "in_stock",
  "https://schema.org/BackOrder": "backorder",
  "https://schema.org/PreOrder": "preorder",
};

describe("disponibilidade igual no feed e na página do produto", () => {
  it.each(["IN_STOCK", "ON_ORDER"] as const)("%s: o dado estruturado da página corresponde ao valor do feed", (a) => {
    expect(SCHEMA_TO_GOOGLE[schemaAvailability(a)]).toBe(googleAvailability(a));
  });

  it("sob encomenda é backorder (produto existente que chega depois), não pré-venda", () => {
    expect(googleAvailability("ON_ORDER")).toBe("backorder");
    expect(schemaAvailability("ON_ORDER")).toBe("https://schema.org/BackOrder");
  });

  it("o feed usa o mesmo mapeamento", () => {
    const p: FeedProduct = {
      id: "p1", sku: "SM-0001", slug: "x", name: "X", shortDescription: null, description: null, priceCents: 1000,
      availability: "ON_ORDER", leadTimeDays: 30, quoteOnly: false, active: true,
      category: { name: "C", parent: null }, images: [{ url: "/fotos/SM-0001/1.webp" }],
    };
    const xml = buildGoogleFeed([p], { quoteThresholdCents: 5_000_000, salesEnabled: true }, "https://simumed.com.br");
    expect(xml).toContain(`<g:availability>${googleAvailability("ON_ORDER")}</g:availability>`);
  });
});
