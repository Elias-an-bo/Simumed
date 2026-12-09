import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getSchoolSession } from "@/lib/escola/session";
import { TICKET_PHOTO_KEY, readTicketPhoto } from "@/lib/storage";

const notFound = () => new Response("not found", { status: 404, headers: { "cache-control": "private, no-store" } });

/** Foto privada de chamado: só para o painel ou para a escola dona do chamado. Qualquer outra coisa é 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!TICKET_PHOTO_KEY.test(key)) return notFound();

  let allowed = (await getSession().catch(() => null)) != null;
  if (!allowed) {
    const school = await getSchoolSession().catch(() => null);
    if (school) {
      const msg = await prisma.ticketMessage.findFirst({
        where: { internal: false, attachments: { has: key }, ticket: { institutionId: school.institution.id } },
        select: { id: true },
      });
      allowed = msg != null;
    }
  }
  if (!allowed) return notFound();

  const data = await readTicketPhoto(key).catch(() => null);
  if (!data) return notFound();
  return new Response(data, {
    headers: { "content-type": "image/webp", "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}
