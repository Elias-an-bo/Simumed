import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runDailyRoutine } from "@/lib/plano/rotina";

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Rotina diária do Plano de Manutenção. Chamada pela função agendada da Netlify (`netlify/functions/rotina-diaria.mts`)
 * com `authorization: Bearer <ROTINA_SECRET>`. Sem a variável configurada a rota não existe (404).
 */
export async function POST(req: Request) {
  const secret = process.env.ROTINA_SECRET;
  if (!secret) return NextResponse.json({ error: "not found" }, { status: 404 });
  const given = req.headers.get("authorization") ?? "";
  // compara os resumos SHA-256 (mesmo tamanho): timingSafeEqual exige tamanhos iguais
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runDailyRoutine());
}
