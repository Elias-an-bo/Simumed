import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { getCategoryTree } from "@/lib/catalog/queries";

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));

describe("getCategoryTree", () => {
  beforeEach(async () => {
    await prisma.orderEvent.deleteMany();
    await prisma.orderItem.deleteMany();
    await prisma.order.deleteMany();
    await prisma.productImage.deleteMany();
    await prisma.product.deleteMany();
    await prisma.category.deleteMany();
  });

  it("esconde categorias e subcategorias sem produtos ativos", async () => {
    const sim = await prisma.category.create({ data: { slug: "simuladores", name: "Simuladores", position: 1 } });
    const rcp = await prisma.category.create({ data: { slug: "rcp", name: "RCP", parentId: sim.id } });
    await prisma.category.create({ data: { slug: "vazia", name: "Vazia", parentId: sim.id } });
    const outros = await prisma.category.create({ data: { slug: "outros", name: "Outros", position: 99 } });
    await prisma.product.create({ data: { sku: "SM-1", slug: "a", name: "A", categoryId: rcp.id } });
    await prisma.product.create({ data: { sku: "SM-2", slug: "b", name: "B", categoryId: outros.id, active: false } });
    const tree = await getCategoryTree();
    expect(tree.map((c) => c.slug)).toEqual(["simuladores"]);
    expect(tree[0].children.map((c) => c.slug)).toEqual(["rcp"]);
  });
});
