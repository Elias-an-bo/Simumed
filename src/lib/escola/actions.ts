"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { sendLoginLink } from "@/lib/plano/emails";
import { equipmentLimitReached } from "@/lib/plano/regras";
import { rateLimit } from "@/lib/security/rate-limit";
import { type ActionResult, NOT_FOUND, fail, writeBlock } from "./guard";
import { createLoginToken, loginLinkUrl } from "./login-token";
import { destroySchoolSession, requireSchool } from "./session";

const TYPES = ["SIMULATOR", "ANATOMICAL_MODEL", "MICROSCOPE", "SOFTWARE", "OTHER"] as const;
const STATUSES = ["WORKING", "IN_MAINTENANCE", "OUT_OF_SERVICE"] as const;
type EqType = (typeof TYPES)[number];
type EqStatus = (typeof STATUSES)[number];

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const opt = (fd: FormData, k: string, max: number) => str(fd, k).slice(0, max) || null;

function parseEquipment(fd: FormData): { error: string } | { data: { type: EqType; name: string; brand: string | null; model: string | null; serialNumber: string | null; location: string | null; status: EqStatus } } {
  const type = str(fd, "type") as EqType;
  const name = str(fd, "name");
  const status = (str(fd, "status") || "WORKING") as EqStatus;
  if (!TYPES.includes(type)) return { error: "Escolha o tipo do equipamento." };
  if (name.length < 2 || name.length > 120) return { error: "Informe o nome do equipamento." };
  if (!STATUSES.includes(status)) return { error: "Situação inválida." };
  return { data: { type, name, brand: opt(fd, "brand", 80), model: opt(fd, "model", 80), serialNumber: opt(fd, "serialNumber", 80), location: opt(fd, "location", 120), status } };
}

/** Sessão + checagem de plano. O institutionId vem sempre da sessão. */
type Writer =
  | { error: { readonly ok: false; readonly error: string } }
  | { error?: undefined; session: Awaited<ReturnType<typeof requireSchool>>; sub: { status: string; equipmentLimit: number } };

async function writer(ownerOnly = false, ignorePlan = false): Promise<Writer> {
  const session = await requireSchool();
  if (ownerOnly && session.user.role !== "OWNER") {
    return { error: fail("Só o responsável da instituição pode fazer isso.") };
  }
  const sub = await prisma.subscription.findFirst({
    where: { institutionId: session.institution.id, status: { not: "PENDING" } },
    orderBy: { createdAt: "desc" },
    select: { status: true, equipmentLimit: true },
  });
  const blocked = ignorePlan ? null : writeBlock(sub);
  if (blocked) return { error: fail(blocked) };
  return { session, sub: sub ?? { status: "PENDING", equipmentLimit: 0 } };
}

class LimitError extends Error {}

export async function addEquipmentAction(fd: FormData): Promise<ActionResult> {
  const w = await writer();
  if (w.error) return w.error;
  const parsed = parseEquipment(fd);
  if ("error" in parsed) return fail(parsed.error);
  const institutionId = w.session.institution.id;
  try {
    await prisma.$transaction(async (tx) => {
      // serializa adições simultâneas da mesma instituição
      await tx.$queryRaw`SELECT id FROM "Institution" WHERE id = ${institutionId} FOR UPDATE`;
      const active = await tx.equipment.count({ where: { institutionId, archivedAt: null } });
      if (equipmentLimitReached(active, w.sub.equipmentLimit)) throw new LimitError();
      await tx.equipment.create({ data: { ...parsed.data, institutionId, coveredSince: new Date() } });
    });
  } catch (e) {
    if (e instanceof LimitError) {
      return fail(`Sua faixa cobre até ${w.sub.equipmentLimit} equipamentos. Arquive um ou fale conosco para mudar de faixa.`);
    }
    throw e;
  }
  revalidatePath("/area-da-escola", "layout");
  return { ok: true };
}

export async function updateEquipmentAction(id: string, fd: FormData): Promise<ActionResult> {
  const w = await writer();
  if (w.error) return w.error;
  const parsed = parseEquipment(fd);
  if ("error" in parsed) return fail(parsed.error);
  const { count } = await prisma.equipment.updateMany({
    where: { id: String(id), institutionId: w.session.institution.id, archivedAt: null },
    data: parsed.data,
  });
  if (count === 0) return fail(NOT_FOUND);
  revalidatePath("/area-da-escola", "layout");
  return { ok: true };
}

export async function archiveEquipmentAction(id: string): Promise<ActionResult> {
  const w = await writer();
  if (w.error) return w.error;
  const { count } = await prisma.equipment.updateMany({
    where: { id: String(id), institutionId: w.session.institution.id, archivedAt: null },
    data: { archivedAt: new Date() },
  });
  if (count === 0) return fail(NOT_FOUND);
  revalidatePath("/area-da-escola", "layout");
  return { ok: true };
}

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const OTHER_INSTITUTION = "Este e-mail já está cadastrado em outra instituição.";
const INVITE_MAIL_FAILED = "A pessoa foi adicionada, mas não conseguimos enviar o e-mail. Ela pode pedir o link em Entrar.";
const ALREADY_MEMBER = "Esta pessoa já faz parte da equipe.";

export async function inviteMemberAction(fd: FormData): Promise<ActionResult> {
  const w = await writer(true);
  if (w.error) return w.error;
  const institutionId = w.session.institution.id;
  const name = str(fd, "name");
  const email = str(fd, "email").toLowerCase();
  if (name.length < 5 || name.length > 120) return fail("Informe nome e sobrenome.");
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Informe um e-mail válido.");
  if (!rateLimit(`convite:${institutionId}`, 10, 60 * 60_000)) return fail("Muitos convites em pouco tempo. Tente de novo em uma hora.");

  let userId: string;
  const existing = await prisma.clientUser.findUnique({ where: { email }, select: { id: true, name: true, institutionId: true, removedAt: true } });
  if (existing) {
    if (existing.institutionId !== institutionId) return fail(OTHER_INSTITUTION);
    if (existing.removedAt == null) return fail(ALREADY_MEMBER);
    const { count } = await prisma.clientUser.updateMany({
      where: { id: existing.id, institutionId, removedAt: { not: null } },
      data: { removedAt: null, role: "MEMBER", name },
    });
    if (count === 0) return fail(ALREADY_MEMBER);
    userId = existing.id;
  } else {
    try {
      userId = (await prisma.clientUser.create({ data: { institutionId, name, email, role: "MEMBER" }, select: { id: true } })).id;
    } catch (e) {
      if (isUnique(e)) return fail(OTHER_INSTITUTION);
      throw e;
    }
  }
  try {
    const token = await createLoginToken(userId);
    if (!(await sendLoginLink(email, name, loginLinkUrl(token)))) return fail(INVITE_MAIL_FAILED);
  } catch (e) {
    console.error("[escola] erro ao enviar convite:", e instanceof Error ? e.message : "falha");
    return fail(INVITE_MAIL_FAILED);
  }
  revalidatePath("/area-da-escola/equipe");
  return { ok: true };
}

export async function removeMemberAction(userId: string): Promise<ActionResult> {
  const w = await writer(true, true);
  if (w.error) return w.error;
  if (String(userId) === w.session.user.id) return fail("Você não pode remover a si mesmo.");
  const { count } = await prisma.clientUser.updateMany({
    where: { id: String(userId), institutionId: w.session.institution.id, role: "MEMBER", removedAt: null },
    data: { removedAt: new Date(), sessionVersion: { increment: 1 } },
  });
  if (count === 0) return fail(NOT_FOUND);
  revalidatePath("/area-da-escola/equipe");
  return { ok: true };
}

export async function logoutSchoolAction() {
  await destroySchoolSession();
  redirect("/area-da-escola/entrar");
}
