import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { listProducts } from "@/lib/catalog/queries";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));

describe("busca do catálogo", () => {
  beforeEach(async () => {
    await prisma.orderEvent.deleteMany();
    await prisma.orderItem.deleteMany();
    await prisma.order.deleteMany();
    await prisma.quoteItem.deleteMany();
    await prisma.productImage.deleteMany();
    await prisma.product.deleteMany();
    await prisma.category.deleteMany();
    const cat = await prisma.category.create({ data: { slug: "micro", name: "Microscópios" } });
    const data = [
      ["SM-0001", "Microscópio biológico binocular"],
      ["SM-0002", "Microscópio estereoscópio trinocular"],
      ["SM-0003", "Simulador de injeção intramuscular"],
      ["SM-0004", "Microscópio inativo"],
    ];
    for (const [sku, name] of data)
      await prisma.product.create({ data: { sku, slug: sku.toLowerCase(), name, categoryId: cat.id, active: sku !== "SM-0004" } });
  });

  it("encontra sem acento, no plural e com palavras em qualquer ordem", async () => {
    expect((await listProducts({ q: "microscopio" })).total).toBe(2);
    expect((await listProducts({ q: "Microscópios" })).total).toBe(2);
    expect((await listProducts({ q: "binocular microscopio" })).items.map((p) => p.sku)).toEqual(["SM-0001"]);
    expect((await listProducts({ q: "injecoes" })).items.map((p) => p.sku)).toEqual(["SM-0003"]);
  });

  it("acha pelo código, ignora inativos e devolve vazio quando nada bate", async () => {
    expect((await listProducts({ q: "sm-0002" })).items.map((p) => p.sku)).toEqual(["SM-0002"]);
    expect((await listProducts({ q: "inativo" })).total).toBe(0);
    expect((await listProducts({ q: "autoclave" })).total).toBe(0);
  });
});
