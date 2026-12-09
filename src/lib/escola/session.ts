import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { sessionSecret, signSession, verifySession } from "@/lib/auth/token";
import { SCHOOL_COOKIE, SCHOOL_SESSION_TTL_SECONDS } from "./cookie";

export { SCHOOL_COOKIE, SCHOOL_SESSION_TTL_SECONDS };

export async function createSchoolSession(userId: string, version: number) {
  const token = await signSession(userId, sessionSecret(), SCHOOL_SESSION_TTL_SECONDS, version, "escola");
  (await cookies()).set(SCHOOL_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SCHOOL_SESSION_TTL_SECONDS,
  });
}

export async function destroySchoolSession() {
  (await cookies()).delete(SCHOOL_COOKIE);
}

export async function getSchoolSession() {
  const token = (await cookies()).get(SCHOOL_COOKIE)?.value;
  const s = await verifySession(token, sessionSecret(), "escola");
  if (!s) return null;
  const user = await prisma.clientUser.findUnique({
    where: { id: s.adminId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      sessionVersion: true,
      removedAt: true,
      institution: { select: { id: true, name: true } },
    },
  });
  // versão trocada ou usuário removido: a sessão não vale mais
  if (!user || user.removedAt != null || user.sessionVersion !== s.version) return null;
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    institution: user.institution,
  };
}

/** Use em toda página e ação da área da escola (além do proxy). */
export async function requireSchool() {
  const session = await getSchoolSession();
  if (!session) redirect("/area-da-escola/entrar");
  return session;
}

/** Só o dono da conta; membro volta para o início da área. */
export async function requireSchoolOwner() {
  const session = await requireSchool();
  if (session.user.role !== "OWNER") redirect("/area-da-escola");
  return session;
}
