import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { getShowcaseProducts } from "@/lib/catalog/queries";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));

describe("vitrine da página inicial", () => {
  beforeEach(async () => {
    await prisma.orderEvent.deleteMany();
    await prisma.orderItem.deleteMany();
    await prisma.order.deleteMany();
    await prisma.quoteItem.deleteMany();
    await prisma.productImage.deleteMany();
    await prisma.product.deleteMany();
    await prisma.category.deleteMany();
    const sim = await prisma.category.create({ data: { slug: "simuladores", name: "Simuladores", position: 0 } });
    const adulto = await prisma.category.create({ data: { slug: "adulto", name: "Adulto", parentId: sim.id } });
    const micro = await prisma.category.create({ data: { slug: "microscopios", name: "Microscópios", position: 1 } });
    const items: [string, string, boolean, boolean, boolean][] = [
      // sku, categoria, com foto, ativo, destaque
      ["SM-0001", adulto.id, true, true, false],
      ["SM-0002", adulto.id, true, true, true],
      ["SM-0003", sim.id, false, true, true],
      ["SM-0004", sim.id, true, false, true],
      ["SM-0005", micro.id, true, true, false],
    ];
    for (const [sku, categoryId, photo, active, featured] of items) {
      await prisma.product.create({
        data: {
          sku,
          slug: sku.toLowerCase(),
          name: sku,
          categoryId,
          active,
          featured,
          images: photo ? { create: { url: `/fotos/${sku}.jpg`, position: 0 } } : undefined,
        },
      });
    }
  });

  it("só mostra produtos ativos com foto, destaques primeiro e intercalando as áreas", async () => {
    const skus = (await getShowcaseProducts(12)).map((p) => p.sku);
    expect(skus).toEqual(["SM-0002", "SM-0005", "SM-0001"]);
    expect((await getShowcaseProducts(2)).map((p) => p.sku)).toEqual(["SM-0002", "SM-0005"]);
  });
});
