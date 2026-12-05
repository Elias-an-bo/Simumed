import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";

/**
 * Trava de força bruta do painel, guardada no banco (vale para todas as instâncias serverless).
 * Conta senhas erradas por IP e por e-mail numa janela de 15 minutos.
 * LGPD: o e-mail é guardado só como hash e os registros somem depois de 1 dia.
 */
export const LOGIN_LIMITS = { perIp: 10, perEmail: 20, windowMs: 15 * 60_000, keepMs: 24 * 3600_000 } as const;

const emailKey = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

export async function loginBlocked(ip: string, email: string): Promise<boolean> {
  const since = new Date(Date.now() - LOGIN_LIMITS.windowMs);
  const [byIp, byEmail] = await Promise.all([
    prisma.loginAttempt.count({ where: { ip, createdAt: { gte: since } } }),
    prisma.loginAttempt.count({ where: { email: emailKey(email), createdAt: { gte: since } } }),
  ]);
  return byIp >= LOGIN_LIMITS.perIp || byEmail >= LOGIN_LIMITS.perEmail;
}

export async function recordLoginFailure(ip: string, email: string): Promise<void> {
  await prisma.loginAttempt.create({ data: { ip, email: emailKey(email) } });
  await prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - LOGIN_LIMITS.keepMs) } } });
}

export async function clearLoginFailures(ip: string, email: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { OR: [{ ip }, { email: emailKey(email) }] } });
}
