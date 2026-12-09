import { prisma } from "@/lib/db";

/** Faturas da instituição, da mais nova para a mais antiga. Fatura paga (com `paidAt` e `method`) é o recibo. */
export function listInvoices(institutionId: string) {
  return prisma.invoice.findMany({
    where: { subscription: { institutionId } },
    orderBy: [{ periodStart: "desc" }, { number: "desc" }],
    select: { id: true, number: true, periodStart: true, periodEnd: true, amountCents: true, status: true, method: true, paidAt: true, pixQrCode: true, pixExpiresAt: true, boletoUrl: true },
  });
}
