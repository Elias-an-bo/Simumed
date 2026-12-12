import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/escola/ActionForm";
import { PhotoInput } from "@/components/escola/PhotoInput";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { getTicket } from "@/lib/escola/chamados";
import { addMessageAction } from "@/lib/escola/chamados-actions";
import { fmtDateTime, fmtDate } from "@/lib/escola/format";
import { writeBlock } from "@/lib/escola/guard";
import { dbInt } from "@/lib/plano/regras";
import { getCurrentSubscription } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";
import { MESSAGE_AUTHOR_LABEL, TICKET_STATUS_LABEL, TICKET_TYPE_LABEL } from "@/lib/plano/labels";

export const metadata: Metadata = { title: "Chamado — área da escola", robots: { index: false } };

export default async function ChamadoPage({ params }: { params: Promise<{ numero: string }> }) {
  const { numero } = await params;
  const { institution } = await requireSchool();
  const n = dbInt(numero);
  if (n == null) notFound();
  const [ticket, sub] = await Promise.all([getTicket(institution.id, n), getCurrentSubscription(institution.id)]);
  if (!ticket) notFound();
  const canWrite = writeBlock(sub) == null;
  return (
    <>
      <Link href="/area-da-escola/chamados" className="text-sm text-muted hover:text-brand">← Chamados</Link>
      <h1 className="mt-1 text-2xl font-bold sm:text-[28px]">Nº {ticket.number} · {ticket.title}</h1>
      <p className="mt-1 text-muted">
        {TICKET_TYPE_LABEL[ticket.type]} · {TICKET_STATUS_LABEL[ticket.status]}
        {ticket.equipment ? ` · ${ticket.equipment.name}` : ""} · aberto em {fmtDate(ticket.createdAt)}
        {ticket.scheduledFor ? ` · agendado para ${fmtDateTime(ticket.scheduledFor)}` : ""}
      </p>
      {ticket.inGracePeriod && (
        <p role="status" className="mt-4 rounded-[var(--radius-control)] border border-line bg-warn-soft px-4 py-3 text-sm text-warn">
          Este reparo foi aberto durante a carência: será orçado à parte, com o desconto do plano.
        </p>
      )}
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>

      <ul className="grid gap-3">
        {ticket.messages.map((m) => (
          <li key={m.id} className={`card p-4 ${m.author === "STAFF" ? "border-brand/40" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-ink">{m.author === "STAFF" ? MESSAGE_AUTHOR_LABEL.STAFF : m.authorName}</span>
              <span className="text-muted">{fmtDateTime(m.createdAt)}</span>
            </div>
            {m.body && <p className="mt-2 whitespace-pre-line text-sm">{m.body}</p>}
            {m.attachments.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {m.attachments.map((k) => (
                  <li key={k}>
                    <a href={`/api/chamados/foto/${k}`} target="_blank" rel="noopener">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/chamados/foto/${k}`} alt="Foto anexada ao chamado" loading="lazy" className="h-24 w-24 rounded-[var(--radius-control)] border border-line object-cover" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      {canWrite && (
        <section className="card mt-6 p-6">
          <h2 className="text-lg font-bold">Responder</h2>
          <div className="mt-4">
            <ActionForm action={addMessageAction.bind(null, ticket.number)} submitLabel="Enviar mensagem" doneLabel="Mensagem enviada." resetOnSuccess>
              <div>
                <label htmlFor="m-body" className="label">Mensagem</label>
                <textarea id="m-body" name="body" maxLength={4000} rows={4} className="field" />
              </div>
              <PhotoInput id="m-photos" />
            </ActionForm>
          </div>
        </section>
      )}
    </>
  );
}
