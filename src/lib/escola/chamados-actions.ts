"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { TicketType } from "@/generated/prisma/client";
import { rateLimit } from "@/lib/security/rate-limit";
import { addSchoolMessage, openTicket } from "./chamados";
import { dbInt } from "@/lib/plano/regras";
import { type ActionResult, fail, NOT_FOUND } from "./guard";
import { requireSchool } from "./session";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
// o campo de arquivo sem seleção chega como um File vazio
const photosOf = (fd: FormData) => fd.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
const TOO_MANY = "Muitos envios em pouco tempo. Tente de novo em alguns minutos.";

/** institutionId e userId vêm da sessão, nunca do formulário. */
export async function openTicketAction(fd: FormData): Promise<ActionResult> {
  const session = await requireSchool();
  if (!rateLimit(`chamado:${session.institution.id}`, 20, 60 * 60_000)) return fail(TOO_MANY);
  const r = await openTicket(
    session.institution.id,
    session.user.id,
    { type: str(fd, "type") as TicketType, equipmentId: str(fd, "equipmentId") || null, title: str(fd, "title"), description: str(fd, "description"), photos: photosOf(fd) },
    new Date(),
  );
  if (!r.ok) return r;
  revalidatePath("/area-da-escola", "layout");
  redirect(`/area-da-escola/chamados/${r.number}`);
}

export async function addMessageAction(ticketNumber: number, fd: FormData): Promise<ActionResult> {
  const session = await requireSchool();
  if (!rateLimit(`chamado-msg:${session.institution.id}`, 60, 60 * 60_000)) return fail(TOO_MANY);
  const number = dbInt(ticketNumber);
  if (number == null) return fail(NOT_FOUND);
  const r = await addSchoolMessage(session.institution.id, session.user.id, number, str(fd, "body"), photosOf(fd));
  if (r.ok) revalidatePath(`/area-da-escola/chamados/${number}`);
  return r;
}
