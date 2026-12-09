import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { ServiceRecordForm } from "@/components/admin/ServiceRecordForm";
import { ValueForm } from "@/components/admin/ValueForm";
import { AdminTitle, InvoiceStatusBadge, SubscriptionStatusBadge, TicketStatusBadge } from "@/components/admin/ui";
import { ConfirmButton } from "@/components/escola/ConfirmButton";
import { prisma } from "@/lib/db";
import { formatCep } from "@/lib/cep";
import { formatDocument } from "@/lib/documents";
import { fmtDate, fmtDateTime } from "@/lib/escola/format";
import { formatBRL } from "@/lib/money";
import { addServiceRecordAction, adminCancelSubscriptionAction, changeTierAction, markInvoicePaidAction, resolveManualReviewAction, schedulePreventiveAction, setInvoiceNfAction } from "@/lib/plano/admin-actions";
import { BILLING_LABEL, EQUIPMENT_STATUS_LABEL, TICKET_TYPE_LABEL } from "@/lib/plano/labels";
import { unresolvedManualReviews } from "@/lib/plano/pendencias";

const METHODS = [
  { value: "PIX", label: "Pix" },
  { value: "BOLETO", label: "Boleto ou transferência" },
  { value: "CARD", label: "Cartão" },
] as const;

export default async function SubscriptionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sub = await prisma.subscription.findUnique({
    where: { id },
    include: {
      institution: { include: { users: { orderBy: [{ role: "asc" }, { createdAt: "asc" }] } } },
      invoices: { orderBy: { createdAt: "desc" } },
      events: { orderBy: { createdAt: "desc" }, take: 60 },
    },
  });
  if (!sub) notFound();
  const [tiers, equipments, tickets, pendingReviews] = await Promise.all([
    prisma.planTier.findMany({ where: { OR: [{ active: true }, { id: sub.tierId }] }, orderBy: { position: "asc" } }),
    prisma.equipment.findMany({ where: { institutionId: sub.institutionId }, orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }], include: { _count: { select: { records: true } } } }),
    prisma.ticket.findMany({ where: { institutionId: sub.institutionId }, orderBy: { createdAt: "desc" }, take: 10 }),
    unresolvedManualReviews(),
  ]);
  const i = sub.institution;
  const active = equipments.filter((e) => !e.archivedAt);
  const overLimit = active.length > sub.equipmentLimit;
  const reviewIds = new Set(pendingReviews.map((e) => e.id));
  const live = sub.status === "ACTIVE" || sub.status === "PAST_DUE";
  const nextTiers = tiers.filter((t) => t.id !== sub.tierId);

  return (
    <>
      <AdminTitle title={`Assinatura #${sub.number} · ${i.name}`} back={{ href: "/admin/assinaturas", label: "Assinaturas" }}>
        <SubscriptionStatusBadge status={sub.status} />
      </AdminTitle>
      {overLimit && (
        <p role="status" className="mb-5 flex items-start gap-2 rounded-[var(--radius-control)] bg-warn-soft p-3 text-sm text-warn">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>A escola tem {active.length} equipamentos ativos e o limite da faixa é {sub.equipmentLimit}: ela não consegue cadastrar mais equipamentos até reduzir ou subir de faixa.</span>
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <section className="card grid gap-6 p-5 sm:grid-cols-2">
            <div>
              <h2 className="text-lg font-bold">Instituição</h2>
              <p className="mt-2 text-sm leading-relaxed">
                {i.name}
                <br />{i.legalName}
                <br />CNPJ {formatDocument(i.cnpj)}
                <br />{i.street}, {i.streetNumber}{i.complement ? ` — ${i.complement}` : ""}, {i.district}
                <br />{i.city}/{i.state} · CEP {formatCep(i.cep)}
                <br />{i.phone}
              </p>
            </div>
            <div>
              <h2 className="text-lg font-bold">Equipe</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {i.users.map((u) => (
                  <li key={u.id} className={u.removedAt ? "text-muted line-through" : ""}>
                    {u.name} · <a className="text-brand" href={`mailto:${u.email}`}>{u.email}</a>
                    <span className="text-xs text-muted"> {u.role === "OWNER" ? "responsável" : "membro"}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="card p-5">
            <h2 className="text-lg font-bold">Faturas</h2>
            <ul className="mt-3 divide-y divide-line text-sm">
              {sub.invoices.length === 0 && <li className="py-3 text-muted">Nenhuma fatura. O plano mensal é cobrado pelo Mercado Pago.</li>}
              {sub.invoices.map((inv) => (
                <li key={inv.id} className="grid gap-3 py-3 lg:grid-cols-[1fr_auto]">
                  <div>
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="num font-semibold">Fatura {inv.number}</span>
                      <span className="num">{formatBRL(inv.amountCents)}</span>
                      <InvoiceStatusBadge status={inv.status} />
                      {inv.status === "PAID" && <span className={`badge ${inv.nfIssued ? "bg-success-soft text-success" : "bg-warn-soft text-warn"}`}>{inv.nfIssued ? "Nota emitida" : "Sem nota fiscal"}</span>}
                    </p>
                    <p className="text-xs text-muted">
                      Período {fmtDate(inv.periodStart)} a {fmtDate(inv.periodEnd)} · vence em {fmtDate(inv.dueAt)}
                      {inv.paidAt ? ` · paga em ${fmtDate(inv.paidAt)}` : ""}
                    </p>
                  </div>
                  <div className="lg:w-72">
                    {inv.status === "OPEN" && <ValueForm action={markInvoicePaidAction.bind(null, inv.id)} label="Baixar como paga, recebida por" submit="Baixar" options={[...METHODS]} confirm="Marcar esta fatura como paga? O plano é renovado como se o pagamento tivesse sido aprovado." />}
                    {inv.status === "PAID" && <ConfirmButton action={setInvoiceNfAction.bind(null, inv.id, !inv.nfIssued)} label={inv.nfIssued ? "Desmarcar nota fiscal" : "Marcar nota fiscal emitida"} confirm={inv.nfIssued ? "Desmarcar a nota fiscal desta fatura?" : "Confirmar que a nota fiscal desta fatura foi emitida?"} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="card p-5">
            <h2 className="text-lg font-bold">Equipamentos ({active.length}/{sub.equipmentLimit})</h2>
            <ul className="mt-3 divide-y divide-line text-sm">
              {equipments.length === 0 && <li className="py-3 text-muted">A escola ainda não cadastrou equipamentos.</li>}
              {equipments.map((e) => (
                <li key={e.id} className="py-3">
                  <details>
                    <summary className="cursor-pointer">
                      <span className={e.archivedAt ? "text-muted line-through" : "font-medium"}>{e.name}</span>
                      <span className="text-muted"> · {EQUIPMENT_STATUS_LABEL[e.status]} · {e._count.records} atendimento(s)</span>
                    </summary>
                    <div className="mt-4">
                      <h3 className="mb-3 font-semibold">Registrar atendimento</h3>
                      <ServiceRecordForm action={addServiceRecordAction.bind(null, e.id, null)} idPrefix={`eq-${e.id}`} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </section>

          <section className="card p-5">
            <h2 className="text-lg font-bold">Chamados recentes</h2>
            <ul className="mt-3 divide-y divide-line text-sm">
              {tickets.length === 0 && <li className="py-3 text-muted">Nenhum chamado.</li>}
              {tickets.map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/chamados/${t.number}`} className="flex items-center gap-3 py-3 hover:text-brand">
                    <span className="num font-semibold">#{t.number}</span>
                    <span className="text-muted">{TICKET_TYPE_LABEL[t.type]}</span>
                    <span className="flex-1 truncate">{t.title}</span>
                    <span className="text-xs text-muted">{fmtDate(t.createdAt)}</span>
                    <TicketStatusBadge status={t.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="card p-5">
            <h2 className="text-lg font-bold">Histórico</h2>
            <ol className="mt-3 space-y-2 text-sm">
              {sub.events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <span className="shrink-0 text-xs text-muted">{fmtDateTime(e.createdAt)}</span>
                  <span className={e.type === "manual-review" ? "font-semibold text-warn" : ""}>{e.message}</span>
                  {reviewIds.has(e.id) && <ConfirmButton action={resolveManualReviewAction.bind(null, e.id)} label="Marcar como resolvido" confirm="Você já corrigiu isso no Mercado Pago?" />}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="card p-5 text-sm">
            <h2 className="text-lg font-bold">Plano</h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted">Faixa</dt><dd>{sub.tierName}</dd>
              <dt className="text-muted">Cobrança</dt><dd>{BILLING_LABEL[sub.billing]}</dd>
              <dt className="text-muted">Valor</dt><dd className="num">{formatBRL(sub.priceCents)}{sub.billing === "MONTHLY_CARD" ? "/mês" : "/ano"}</dd>
              <dt className="text-muted">Limite</dt><dd>{sub.equipmentLimit} equipamentos</dd>
              <dt className="text-muted">Revisões</dt><dd>{sub.revisionsPerYear} por ano</dd>
              <dt className="text-muted">Peças</dt><dd>{sub.partsDiscountPercent}% de desconto</dd>
              <dt className="text-muted">Início</dt><dd>{sub.startedAt ? fmtDate(sub.startedAt) : "—"}</dd>
              <dt className="text-muted">Vigência</dt><dd>{sub.currentPeriodEnd ? `até ${fmtDate(sub.currentPeriodEnd)}` : "—"}</dd>
              <dt className="text-muted">Carência</dt><dd>{sub.graceEndsAt ? `até ${fmtDate(sub.graceEndsAt)}` : "—"}</dd>
              {sub.minTermEndsAt && <><dt className="text-muted">Permanência</dt><dd>até {fmtDate(sub.minTermEndsAt)}</dd></>}
              {sub.canceledAt && <><dt className="text-muted">Cancelada</dt><dd>{fmtDate(sub.canceledAt)}{sub.cancelReason ? ` · ${sub.cancelReason}` : ""}</dd></>}
              <dt className="text-muted">Termo</dt><dd>versão {sub.termsVersion}, aceito em {fmtDate(sub.termsAcceptedAt)}</dd>
              {sub.mpPreapprovalId && <><dt className="text-muted">Mercado Pago</dt><dd className="break-all text-xs">{sub.mpPreapprovalId}</dd></>}
            </dl>
          </section>
          {live && (
            <section className="card grid gap-5 p-5">
              <h2 className="text-lg font-bold">Ações</h2>
              <ValueForm action={schedulePreventiveAction.bind(null, sub.id)} label="Agendar a próxima revisão" submit="Agendar" type="date" />
              {nextTiers.length > 0 && (
                <div>
                  <ValueForm
                    action={changeTierAction.bind(null, sub.id)}
                    label="Trocar de faixa"
                    submit="Trocar"
                    options={nextTiers.map((t) => ({ value: t.id, label: `${t.name} · ${formatBRL(sub.billing === "MONTHLY_CARD" ? t.monthlyCents : t.annualCents)}` }))}
                    confirm="Trocar a faixa? No plano mensal, as próximas cobranças passam ao novo valor. Faturas já emitidas não mudam."
                  />
                  <p className="mt-1 text-xs text-muted">Atualiza o valor no Mercado Pago (mensal). Faturas já emitidas mantêm o valor.</p>
                </div>
              )}
            </section>
          )}
          {sub.status !== "CANCELED" && (
            <section className="card p-5">
              <h2 className="text-lg font-bold">Cancelar assinatura</h2>
              <p className="mb-3 mt-1 text-xs text-muted">Sem a regra de permanência. No plano mensal, cancela também no Mercado Pago; as faturas em aberto são canceladas.</p>
              <ValueForm action={adminCancelSubscriptionAction.bind(null, sub.id)} label="Motivo" submit="Cancelar assinatura" type="text" placeholder="Ex.: pedido da escola" confirm="Cancelar esta assinatura? Não dá para desfazer." danger />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
