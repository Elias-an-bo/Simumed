import { z } from "zod";
import { prisma } from "@/lib/db";
import { estimateMissingDims } from "./markup";
import { recomputePrices } from "./reprice";

const fileSchema = z.record(
  z.string().regex(/^SM-\d{4,}$/),
  z.object({
    supplierCode: z.string().max(60).optional(),
    costCents: z.number().int().min(0).max(100_000_000),
    supplierUrl: z.string().nullable().optional(),
    availability: z.enum(["IN_STOCK", "ON_ORDER", "ON_REQUEST"]).optional(),
    leadTimeDays: z.number().int().min(0).max(730).nullable().optional(),
    weightKg: z.number().min(0).max(5000).optional(),
    lengthCm: z.number().min(0).max(1000).optional(),
    widthCm: z.number().min(0).max(1000).optional(),
    heightCm: z.number().min(0).max(1000).optional(),
    name: z.string().min(3).max(200).optional(),
    previousName: z.string().max(200).optional(),
  }),
);

/**
 * Importa o arquivo privado da cotação (gerado pelo catalog:import): custo, código do fornecedor e,
 * quando presentes, disponibilidade, prazo e medidas. Medidas zeradas na cotação não apagam as atuais.
 * Depois recalcula os preços.
 */
export async function importCosts(raw: string): Promise<{ updated: number; unknown: number; repriced: number }> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("Arquivo de custos inválido (não é JSON). Use o arquivo custos.json gerado a partir da cotação.");
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Arquivo de custos inválido (${issue?.path.join(" ")}: ${issue?.message}). Use o arquivo custos.json gerado a partir da cotação.`);
  }
  const data = parsed.data;
  const skus = Object.keys(data);
  const rows = await prisma.product.findMany({ where: { sku: { in: skus } }, select: { sku: true, name: true } });
  const currentName = new Map(rows.map((p) => [p.sku, p.name]));
  const existing = new Set(currentName.keys());
  let updated = 0;
  for (const sku of skus) {
    if (!existing.has(sku)) continue;
    const row = data[sku];
    const hasDims = !!(row.weightKg && row.lengthCm && row.widthCm && row.heightCm);
    const dims = hasDims
      ? estimateMissingDims({ weightKg: row.weightKg!, lengthCm: row.lengthCm!, widthCm: row.widthCm!, heightCm: row.heightCm!, costCents: row.costCents })
      : null;
    // nome corrigido pelo fornecedor só substitui se ninguém editou o nome no painel
    const rename = row.name && row.previousName && currentName.get(sku) === row.previousName && row.name !== row.previousName;
    await prisma.product.update({
      where: { sku },
      data: {
        costCents: row.costCents,
        ...(rename ? { name: row.name } : {}),
        ...(row.supplierCode ? { supplierCode: row.supplierCode } : {}),
        ...(row.availability ? { availability: row.availability, leadTimeDays: row.leadTimeDays ?? null } : {}),
        ...(dims
          ? { weightKg: dims.weightKg, lengthCm: dims.lengthCm, widthCm: dims.widthCm, heightCm: dims.heightCm, dimsEstimated: false, freightOnRequest: dims.freightOnRequest }
          : {}),
      },
    });
    updated++;
  }
  const repriced = await recomputePrices();
  return { updated, unknown: skus.length - updated, repriced };
}
