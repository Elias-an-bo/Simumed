import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getOrderWithToken } from "@/lib/orders/access";
import { applyPaymentUpdate } from "@/lib/orders/apply-payment";
import { tokenMatches } from "@/lib/plano/actions";
import { applyInvoicePayment } from "@/lib/plano/faturas";

/** Só para desenvolvimento/testes com PAYMENT_PROVIDER=fake: simula a aprovação do Pix/boleto (pedido ou fatura do plano). */
export async function POST(req: Request) {
  if (process.env.PAYMENT_PROVIDER !== "fake" || process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const { id, invoiceId, t } = (await req.json().catch(() => ({}))) as { id?: string; invoiceId?: string; t?: string };
  if (invoiceId) {
    const inv = typeof invoiceId === "string" ? await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { subscription: true } }) : null;
    if (!inv?.paymentId || !tokenMatches(inv.subscription.accessToken, t)) return NextResponse.json({ error: "Fatura não encontrada." }, { status: 404 });
    return NextResponse.json(await applyInvoicePayment(inv.id, { id: inv.paymentId, status: "approved" }));
  }
  const order = id ? await getOrderWithToken(id, t) : null;
  if (!order?.paymentId) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  return NextResponse.json(await applyPaymentUpdate(order.id, { id: order.paymentId, status: "approved" }));
}
