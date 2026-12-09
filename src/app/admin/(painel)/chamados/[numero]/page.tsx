import Link from "next/link";
import { notFound } from "next/navigation";
import { ServiceRecordForm } from "@/components/admin/ServiceRecordForm";
import { ValueForm } from "@/components/admin/ValueForm";
import { AdminTitle, TicketStatusBadge } from "@/components/admin/ui";
import { ActionForm } from "@/components/escola/ActionForm";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/escola/format";
import { addServiceRecordAction, scheduleTicketAction, setTicketStatusAction, staffMessageAction } from "@/lib/plano/admin-actions";
import { MESSAGE_AUTHOR_LABEL, TICKET_STATUS_LABEL, TICKET_TYPE_LABEL } from "@/lib/plano/labels";
import { TICKET_TRANSITIONS } from "@/lib/plano/regras";

export default async function TicketDetail({ params }: { params: Promise<{ numero: string }> }) {
  const { numero } = await params;
  const n = Number(numero);
  if (!Number.isInteger(n)) notFound();
  const ticket = await prisma.ticket.findUnique({
    where: { number: n },
    include: {
      institution: { select: { id: true, name: true } },
      equipment: { select: { id: true, name: true } },
      openedBy: { select: { name: true, email: true } },
      messages: { orderBy: { createdAt: "asc" } },
      records: { orderBy: { performedAt: "desc" } },
    },
  });
  if (!ticket) notFound();
  const sub = await prisma.subscription.findFirst({ where: { institutionId: ticket.institution.id, status: { not: "PENDING" } }, orderBy: { createdAt: "desc" }, select: { id: true, number: true } });
  const next = TICKET_TRANSITIONS[ticket.status];

  return (
    <>
      <AdminTitle title={`Chamado #${ticket.number} · ${ticket.title}`} back={{ href: "/admin/chamados", label: "Chamados" }}>
        <TicketStatusBadge status={ticket.status} />
      </AdminTitle>
      <p className="-mt-3 mb-5 text-sm text-muted">
        {TICKET_TYPE_LABEL[ticket.type]} · {sub ? <Link href={`/admin/assinaturas/${sub.id}`} className="text-brand">{ticket.institution.name}</Link> : ticket.institution.name}
        {ticket.equipment ? ` · ${ticket.equipment.name}` : ""} · aberto em {fmtDate(ticket.createdAt)}
        {ticket.openedBy ? ` por ${ticket.openedBy.name} (${ticket.openedBy.email})` : ""}
        {ticket.scheduledFor ? ` · agendado para ${fmtDate(ticket.scheduledFor)}` : ""}
      </p>
      {ticket.inGracePeriod && (
        <p role="status" className="mb-5 rounded-[var(--radius-control)] bg-warn-soft p-3 text-sm text-warn">Aberto durante a carência: o reparo é orçado à parte, com o desconto do plano.</p>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <ul className="grid gap-3">
            {ticket.messages.map((m) => (
              <li key={m.id} className={`card p-4 ${m.internal ? "border-warn/50 bg-warn-soft" : m.author === "STAFF" ? "border-brand/40" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-ink">
                    {m.authorName} <span className="font-normal text-muted">· {MESSAGE_AUTHOR_LABEL[m.author]}</span>
                    {m.internal && <span className="ml-2 badge bg-warn-soft text-warn">Nota interna: a escola não vê</span>}
                  </span>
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

          <section className="card p-5">
            <h2 className="text-lg font-bold">Responder</h2>
            <div className="mt-4">
              <ActionForm action={staffMessageAction.bind(null, ticket.number)} submitLabel="Enviar" doneLabel="Mensagem registrada." resetOnSuccess>
                <div>
                  <label htmlFor="sm-body" className="label">Mensagem</label>
                  <textarea id="sm-body" name="body" maxLength={4000} rows={4} className="field" required />
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="internal" className="mt-1" />
                  <span>Nota interna: só a equipe vê, a escola não é avisada.</span>
                </label>
                <p className="text-xs text-muted">Resposta que a escola vê: ela é avisada por e-mail e o prazo de 1 dia útil deixa de contar.</p>
              </ActionForm>
            </div>
          </section>

          {ticket.records.length > 0 && (
            <section className="card p-5">
              <h2 className="text-lg font-bold">Atendimentos deste chamado</h2>
              <ul className="mt-3 divide-y divide-line text-sm">
                {ticket.records.map((r) => (
                  <li key={r.id} className="py-2">
                    <span className="font-medium">{fmtDate(r.performedAt)}</span> · {r.technician} — {r.description}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          {next.length > 0 && (
            <section className="card grid gap-5 p-5">
              <h2 className="text-lg font-bold">Andamento</h2>
              <ValueForm action={setTicketStatusAction.bind(null, ticket.number)} label="Mudar a situação" submit="Salvar" options={next.map((s) => ({ value: s, label: TICKET_STATUS_LABEL[s] }))} />
              <ValueForm action={scheduleTicketAction.bind(null, ticket.number)} label="Agendar visita" submit="Agendar" type="date" />
              {ticket.type === "PREVENTIVE" && <p className="-mt-3 text-xs text-muted">Ao agendar uma revisão preventiva, a escola é avisada por e-mail.</p>}
            </section>
          )}
          {ticket.equipment && (
            <section className="card p-5">
              <h2 className="text-lg font-bold">Registrar atendimento</h2>
              <p className="mb-3 mt-1 text-xs text-muted">Entra no histórico de {ticket.equipment.name} e na economia do ano da escola.</p>
              <ServiceRecordForm action={addServiceRecordAction.bind(null, ticket.equipment.id, ticket.number)} idPrefix="tk" />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
