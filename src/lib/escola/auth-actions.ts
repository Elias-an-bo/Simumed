"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { sendLoginLink } from "@/lib/plano/emails";
import { clientIp, rateLimit } from "@/lib/security/rate-limit";
import { consumeLoginToken, createLoginToken, loginLinkUrl } from "./login-token";
import { createSchoolSession } from "./session";

export type LoginLinkState = { status: "idle" } | { status: "sent"; message: string };

const SENT: LoginLinkState = {
  status: "sent",
  message: "Se o e-mail estiver cadastrado, enviamos um link de acesso. Ele vale por 15 minutos.",
};

export async function requestLoginLinkAction(_prev: LoginLinkState, fd: FormData): Promise<LoginLinkState> {
  if (String(fd.get("website") ?? "").trim() !== "") return SENT; // robô: finge sucesso
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!email || email.length > 200) return SENT;

  const ip = clientIp(await headers());
  if (!rateLimit(`login-link:ip:${ip}`, 5, 10 * 60_000)) return SENT;
  if (!rateLimit(`login-link:email:${email}`, 3, 15 * 60_000)) return SENT;

  try {
    const user = await prisma.clientUser.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, removedAt: true, institutionId: true },
    });
    if (!user || user.removedAt != null) return SENT;
    const subscribed = await prisma.subscription.findFirst({
      where: { institutionId: user.institutionId, status: { not: "PENDING" } },
      select: { id: true },
    });
    if (!subscribed) return SENT;
    // token + e-mail saem do caminho da resposta: o tempo não revela se o e-mail existe
    after(async () => {
      try {
        const token = await createLoginToken(user.id);
        await sendLoginLink(user.email, user.name, loginLinkUrl(token));
      } catch (e) {
        console.error("[escola] erro ao enviar link de acesso:", e instanceof Error ? e.message : "falha");
      }
    });
  } catch (e) {
    console.error("[escola] erro ao enviar link de acesso:", e instanceof Error ? e.message : "falha");
  }
  return SENT;
}

export async function confirmLoginAction(fd: FormData) {
  const token = String(fd.get("t") ?? "");
  let ok = false;
  try {
    const found = await consumeLoginToken(token);
    if (found) {
      const user = await prisma.clientUser.update({
        where: { id: found.userId },
        data: { lastLoginAt: new Date() },
        select: { id: true, sessionVersion: true },
      });
      await createSchoolSession(user.id, user.sessionVersion);
      ok = true;
    }
  } catch (e) {
    console.error("[escola] erro ao confirmar acesso:", e instanceof Error ? e.message : "falha");
  }
  // redirect() lança por desenho: fica fora do try
  redirect(ok ? "/area-da-escola" : "/area-da-escola/entrar?erro=link");
}
