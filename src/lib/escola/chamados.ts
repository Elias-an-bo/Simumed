import type { TicketType } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { sendTicketMessageToStore, sendTicketOpened } from "@/lib/plano/emails";
import { coverage } from "@/lib/plano/regras";
import { deleteTicketPhoto, prepareTicketPhoto, storeTicketPhoto } from "@/lib/storage";
import { NOT_FOUND, type ActionResult, fail, writeBlock } from "./guard";
import { getCurrentSubscription } from "./queries";

export const MAX_PHOTOS = 3;
const TYPES: TicketType[] = ["CORRECTIVE", "PREVENTIVE", "QUESTION"];
const FINAL = ["DONE", "CANCELED"] as const;

export type OpenTicketInput = { type: TicketType; equipmentId?: string | null; title: string; description: string; photos: File[] };
export type OpenTicketResult = { ok: true; number: number } | { ok: false; error: string };

/**
 * Valida TODAS as fotos antes de gravar qualquer uma; depois grava. Devolve as chaves.
 * Quem chama apaga as chaves (`discardPhotos`) se a gravação no banco falhar.
 */
async function savePhotos(photos: File[]): Promise<{ keys: string[] } | { error: string }> {
  if (photos.length > MAX_PHOTOS) return { error: `Envie no máximo ${MAX_PHOTOS} fotos por mensagem.` };
  let converted: Buffer[];
  try {
    converted = await Promise.all(photos.map(prepareTicketPhoto));
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Foto inválida." };
  }
  const keys: string[] = [];
  try {
    for (const webp of converted) keys.push(await storeTicketPhoto(webp));
  } catch (e) {
    await discardPhotos(keys);
    console.error("[chamados] falha ao gravar foto:", e instanceof Error ? e.message : "falha");
    return { error: "Não foi possível salvar as fotos. Tente de novo." };
  }
  return { keys };
}

const discardPhotos = (keys: string[]) => Promise.all(keys.map((k) => deleteTicketPhoto(k))).then(() => undefined);

/** Abre um chamado. institutionId e userId vêm da sessão; tudo é conferido contra a instituição. */
export async function openTicket(institutionId: string, userId: string, input: OpenTicketInput, now: Date): Promise<OpenTicketResult> {
  const title = String(input.title ?? "").trim();
  const description = String(input.description ?? "").trim();
  if (!TYPES.includes(input.type)) return fail("Escolha o tipo do chamado.");
  if (title.length < 3 || title.length > 120) return fail("Informe um título para o chamado.");
  if (description.length < 5 || description.length > 4000) return fail("Descreva o que está acontecendo (até 4000 caracteres).");
  const photos = input.photos ?? [];
  if (photos.length > MAX_PHOTOS) return fail(`Envie no máximo ${MAX_PHOTOS} fotos por mensagem.`);

  const sub = await getCurrentSubscription(institutionId);
  if (!sub) return fail(writeBlock(null)!);
  const cov = coverage(sub, now);
  if (!cov.canOpenTickets) return fail(writeBlock(sub) ?? "Seu plano não permite abrir chamados.");

  const [user, institution] = await Promise.all([
    prisma.clientUser.findFirst({ where: { id: userId, institutionId, removedAt: null }, select: { name: true, email: true } }),
    prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } }),
  ]);
  if (!user || !institution) return fail(NOT_FOUND);
  const equipmentId = input.equipmentId ? String(input.equipmentId) : null;
  if (equipmentId) {
    const eq = await prisma.equipment.findFirst({ where: { id: equipmentId, institutionId, archivedAt: null }, select: { id: true } });
    if (!eq) return fail(NOT_FOUND);
  }

  const saved = await savePhotos(photos);
  if ("error" in saved) return fail(saved.error);

  const inGracePeriod = !cov.correctiveCovered && input.type === "CORRECTIVE";
  let number: number;
  try {
    const t = await prisma.ticket.create({
      data: {
        institutionId,
        equipmentId,
        openedById: userId,
        type: input.type,
        title,
        description,
        inGracePeriod,
        messages: { create: { author: "SCHOOL", authorName: user.name, clientUserId: userId, body: description, attachments: saved.keys } },
      },
      select: { number: true },
    });
    number = t.number;
  } catch (e) {
    await discardPhotos(saved.keys);
    throw e;
  }

  try {
    await sendTicketOpened(user.email, user.name, { number, title, graceEndsAt: inGracePeriod ? sub.graceEndsAt : null });
  } catch (e) {
    console.error("[chamados] e-mail da escola falhou:", e instanceof Error ? e.message : "falha");
  }
  await sendTicketMessageToStore({ number, title, institutionName: institution.name, authorName: user.name, body: description, photos: saved.keys.length, isNew: true });
  return { ok: true, number };
}

/** Resposta da escola em um chamado dela. */
export async function addSchoolMessage(institutionId: string, userId: string, ticketNumber: number, body: string, photos: File[]): Promise<ActionResult> {
  const text = String(body ?? "").trim();
  if (text.length > 4000) return fail("A mensagem pode ter até 4000 caracteres.");
  if (text.length === 0 && photos.length === 0) return fail("Escreva uma mensagem ou anexe uma foto.");
  if (photos.length > MAX_PHOTOS) return fail(`Envie no máximo ${MAX_PHOTOS} fotos por mensagem.`);

  const blocked = writeBlock(await getCurrentSubscription(institutionId));
  if (blocked) return fail(blocked);

  const number = Number(ticketNumber);
  if (!Number.isInteger(number)) return fail(NOT_FOUND);
  const [ticket, user, institution] = await Promise.all([
    prisma.ticket.findFirst({ where: { number, institutionId }, select: { id: true, title: true } }),
    prisma.clientUser.findFirst({ where: { id: userId, institutionId, removedAt: null }, select: { name: true } }),
    prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } }),
  ]);
  if (!ticket || !user || !institution) return fail(NOT_FOUND);

  const saved = await savePhotos(photos);
  if ("error" in saved) return fail(saved.error);
  try {
    await prisma.ticketMessage.create({
      data: { ticketId: ticket.id, author: "SCHOOL", authorName: user.name, clientUserId: userId, body: text, attachments: saved.keys },
    });
  } catch (e) {
    await discardPhotos(saved.keys);
    throw e;
  }
  await sendTicketMessageToStore({ number, title: ticket.title, institutionName: institution.name, authorName: user.name, body: text, photos: saved.keys.length, isNew: false });
  return { ok: true };
}

export function listTickets(institutionId: string, opts: { open?: boolean } = {}) {
  return prisma.ticket.findMany({
    where: {
      institutionId,
      ...(opts.open === undefined ? {} : { status: opts.open ? { notIn: [...FINAL] } : { in: [...FINAL] } }),
    },
    orderBy: { createdAt: "desc" },
    include: { equipment: { select: { name: true } } },
  });
}

/** null se o chamado for de outra instituição. A escola nunca recebe mensagens internas. */
export function getTicket(institutionId: string, number: number) {
  return prisma.ticket.findFirst({
    where: { number, institutionId },
    include: {
      equipment: { select: { id: true, name: true } },
      messages: { where: { internal: false }, orderBy: { createdAt: "asc" } },
    },
  });
}
