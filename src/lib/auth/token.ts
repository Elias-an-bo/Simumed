import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "simumed_admin";
export const SESSION_TTL_SECONDS = 7 * 24 * 3600;

/** Público do token: o painel e a área da escola não aceitam o token um do outro. */
export type SessionAudience = "admin" | "escola";

const key = (secret: string) => new TextEncoder().encode(secret);

/** `version` acompanha o sessionVersion do usuário: trocar a senha aumenta a versão e derruba as sessões antigas. */
export async function signSession(
  adminId: string,
  secret: string,
  ttlSeconds = SESSION_TTL_SECONDS,
  version = 0,
  audience: SessionAudience = "admin",
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ v: version })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(adminId)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(key(secret));
}

export async function verifySession(
  token: string | undefined | null,
  secret: string,
  audience: SessionAudience = "admin",
): Promise<{ adminId: string; version: number } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"], audience });
    const version = typeof payload.v === "number" && Number.isInteger(payload.v) ? payload.v : 0;
    return payload.sub ? { adminId: payload.sub, version } : null;
  } catch {
    return null;
  }
}

export function sessionSecret(): string {
  const s = process.env.SESSION_SECRET ?? "";
  if (s.length < 32) {
    if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET precisa ter pelo menos 32 caracteres");
    return "dev-only-secret-change-me-0123456789abcdef";
  }
  return s;
}
