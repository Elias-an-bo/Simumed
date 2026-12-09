import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { siteUrl } from "@/lib/email/templates";

const TOKEN_TTL_MS = 15 * 60_000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Gera um link de uso único. Só o SHA-256 vai para o banco. */
export async function createLoginToken(userId: string, now = new Date()): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await prisma.loginToken.create({
    data: { userId, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + TOKEN_TTL_MS) },
  });
  return token;
}

/** Consome o token de forma atômica: um único UPDATE decide quem usa. */
export async function consumeLoginToken(token: string, now = new Date()): Promise<{ userId: string } | null> {
  if (!token || token.length > 200) return null;
  const tokenHash = hashToken(token);
  const { count } = await prisma.loginToken.updateMany({
    where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (count !== 1) return null;
  const row = await prisma.loginToken.findUnique({ where: { tokenHash }, select: { user: { select: { id: true, removedAt: true } } } });
  if (!row || row.user.removedAt != null) return null;
  return { userId: row.user.id };
}

export const loginLinkUrl = (token: string) => `${siteUrl()}/area-da-escola/entrar/confirmar?t=${token}`;
