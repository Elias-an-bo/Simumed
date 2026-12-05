import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { rankProducts } from "@/lib/assistant/search";
import { interleave } from "@/lib/showcase/ring";

/** Campos que podem ir para a vitrine. Custo, markup e código do fornecedor nunca saem daqui. */
export const publicProductSelect = {
  id: true,
  sku: true,
  slug: true,
  name: true,
  shortDescription: true,
  description: true,
  priceCents: true,
  availability: true,
  leadTimeDays: true,
  weightKg: true,
  lengthCm: true,
  widthCm: true,
  heightCm: true,
  warrantyDays: true,
  quoteOnly: true,
  freightOnRequest: true,
  active: true,
  featured: true,
  updatedAt: true,
  category: { select: { slug: true, name: true, parent: { select: { slug: true, name: true } } } },
  images: { select: { url: true, alt: true }, orderBy: { position: "asc" } },
} satisfies Prisma.ProductSelect;

export type PublicProduct = Prisma.ProductGetPayload<{ select: typeof publicProductSelect }>;

export type SortKey = "relevancia" | "menor-preco" | "maior-preco" | "nome";

export function rootCategorySlug(p: Pick<PublicProduct, "category">): string {
  return p.category.parent?.slug ?? p.category.slug;
}

export const getCategoryTree = cache(async () => {
  const parents = await prisma.category.findMany({
    where: { parentId: null },
    orderBy: { position: "asc" },
    include: {
      children: { orderBy: { name: "asc" }, include: { _count: { select: { products: { where: { active: true } } } } } },
      _count: { select: { products: { where: { active: true } } } },
    },
  });
  // categorias sem produtos ativos não aparecem no menu nem nas listas
  return parents
    .map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      count: p._count.products + p.children.reduce((s, c) => s + c._count.products, 0),
      children: p.children
        .filter((c) => c._count.products > 0)
        .map((c) => ({ id: c.id, slug: c.slug, name: c.name, count: c._count.products })),
    }))
    .filter((p) => p.count > 0);
});

export type CategoryNode = Awaited<ReturnType<typeof getCategoryTree>>[number];

/** Uma foto representativa por categoria principal (destaques primeiro), para o índice da página inicial. */
export const getCategoryCovers = cache(async (): Promise<Record<string, { url: string; alt: string | null }>> => {
  const parents = await prisma.category.findMany({ where: { parentId: null }, select: { id: true, slug: true } });
  const covers = await Promise.all(
    parents.map(async (c) => {
      const img = await prisma.productImage.findFirst({
        where: {
          position: 0,
          product: { active: true, OR: [{ categoryId: c.id }, { category: { parentId: c.id } }] },
        },
        orderBy: [{ product: { featured: "desc" } }, { product: { priceCents: "desc" } }],
        select: { url: true, alt: true },
      });
      return [c.slug, img] as const;
    }),
  );
  return Object.fromEntries(covers.filter((c): c is [string, { url: string; alt: string | null }] => c[1] !== null));
});

export async function getCategoryBySlug(slug: string) {
  return prisma.category.findUnique({
    where: { slug },
    include: { parent: true, children: { orderBy: { name: "asc" } } },
  });
}

function orderFor(sort: SortKey): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case "menor-preco":
      return [{ priceCents: "asc" }];
    case "maior-preco":
      return [{ priceCents: "desc" }];
    case "nome":
      return [{ name: "asc" }];
    default:
      return [{ featured: "desc" }, { availability: "asc" }, { name: "asc" }];
  }
}

export async function listProducts(opts: {
  q?: string;
  categorySlug?: string;
  availability?: "IN_STOCK" | "ON_ORDER" | "ON_REQUEST";
  sort?: SortKey;
  page?: number;
  perPage?: number;
}): Promise<{ items: PublicProduct[]; total: number; page: number; pages: number }> {
  const perPage = opts.perPage ?? 24;
  const page = Math.max(1, opts.page ?? 1);
  const where: Prisma.ProductWhereInput = { active: true };
  if (opts.categorySlug) {
    where.OR = [{ category: { slug: opts.categorySlug } }, { category: { parent: { slug: opts.categorySlug } } }];
  }
  if (opts.availability) where.availability = opts.availability;
  const q = opts.q?.trim().slice(0, 120);
  if (q) {
    // busca sem acento e sem plural (o Postgres não faz isso sozinho); o catálogo é pequeno, então filtra em memória
    const candidates = await prisma.product.findMany({ where, select: { id: true, name: true, sku: true } });
    where.id = { in: rankProducts(candidates, q, Infinity).map((p) => p.id) };
  }

  const [items, total] = await Promise.all([
    prisma.product.findMany({
      where,
      select: publicProductSelect,
      orderBy: orderFor(opts.sort ?? "relevancia"),
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.product.count({ where }),
  ]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / perPage)) };
}

export async function getProductBySlug(slug: string): Promise<PublicProduct | null> {
  return prisma.product.findFirst({ where: { slug, active: true }, select: publicProductSelect });
}

export async function getFeaturedProducts(take = 8): Promise<PublicProduct[]> {
  return prisma.product.findMany({
    where: { active: true, featured: true },
    select: publicProductSelect,
    orderBy: { updatedAt: "desc" },
    take,
  });
}

/** Vitrine da página inicial: produtos com foto de todas as áreas, destaques primeiro, intercalados por categoria. */
export async function getShowcaseProducts(max = 12, perCategory = 3): Promise<PublicProduct[]> {
  const parents = await prisma.category.findMany({ where: { parentId: null }, orderBy: { position: "asc" }, select: { id: true } });
  const groups = await Promise.all(
    parents.map((c) =>
      prisma.product.findMany({
        where: { active: true, images: { some: {} }, OR: [{ categoryId: c.id }, { category: { parentId: c.id } }] },
        select: publicProductSelect,
        orderBy: [{ featured: "desc" }, { priceCents: "desc" }],
        take: perCategory,
      }),
    ),
  );
  return interleave(groups.filter((g) => g.length > 0), max);
}

export async function getRelatedProducts(product: PublicProduct, take = 4): Promise<PublicProduct[]> {
  return prisma.product.findMany({
    where: { active: true, id: { not: product.id }, category: { slug: product.category.slug } },
    select: publicProductSelect,
    orderBy: [{ featured: "desc" }, { name: "asc" }],
    take,
  });
}

export async function getAllProductSlugs(): Promise<{ slug: string; updatedAt: Date }[]> {
  return prisma.product.findMany({ where: { active: true }, select: { slug: true, updatedAt: true } });
}
