import { NextResponse } from "next/server";
import { handleInvoicePay } from "@/lib/plano/actions";

export async function POST(req: Request) {
  const raw = await req.json().catch(() => null);
  const r = await handleInvoicePay(raw, req.headers);
  return NextResponse.json(r.body, { status: r.status });
}
