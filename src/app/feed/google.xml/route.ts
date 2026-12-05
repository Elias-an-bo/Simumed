import { prisma } from "@/lib/db";
import { buildGoogleFeed } from "@/lib/feeds/google";
import { getSettings } from "@/lib/settings";

/** Feed para o Google Merchant Center (listagens gratuitas do Google Shopping). */
export const revalidate = 3600;

export async function GET() {
  const [settings, products] = await Promise.all([
    getSettings(),
    prisma.product.findMany({
      where: { active: true },
      orderBy: [{ featured: "desc" }, { name: "asc" }],
      select: {
        id: true, sku: true, slug: true, name: true, shortDescription: true, description: true, priceCents: true,
        availability: true, leadTimeDays: true, quoteOnly: true, active: true,
        category: { select: { name: true, parent: { select: { name: true } } } },
        images: { select: { url: true }, orderBy: { position: "asc" } },
      },
    }),
  ]);
  const site = process.env.SITE_URL ?? "https://simumed.com.br";
  return new Response(buildGoogleFeed(products, settings, site), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=3600" },
  });
}
