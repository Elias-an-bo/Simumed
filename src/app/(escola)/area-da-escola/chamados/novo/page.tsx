import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/escola/ActionForm";
import { PhotoInput } from "@/components/escola/PhotoInput";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { openTicketAction } from "@/lib/escola/chamados-actions";
import { fmtDayMonth } from "@/lib/escola/format";
import { getCurrentSubscription, listEquipment } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";
import { coverage } from "@/lib/plano/regras";

export const metadata: Metadata = { title: "Novo chamado — área da escola", robots: { index: false } };

export default async function NovoChamadoPage() {
  const { institution } = await requireSchool();
  const [sub, equipment] = await Promise.all([getCurrentSubscription(institution.id), listEquipment(institution.id)]);
  const cov = sub ? coverage(sub, new Date()) : null;
  const inGrace = !!cov?.canOpenTickets && !cov.correctiveCovered && sub?.graceEndsAt != null;
  return (
    <>
      <Link href="/area-da-escola/chamados" className="text-sm text-muted hover:text-brand">← Chamados</Link>
      <h1 className="mt-1 text-2xl font-bold sm:text-[28px]">Abrir chamado</h1>
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>
      {cov?.canOpenTickets && (
        <>
          {inGrace && (
            <p role="status" className="mb-6 rounded-[var(--radius-control)] border border-line bg-warn-soft px-4 py-3 text-sm text-warn">
              Em carência até {fmtDayMonth(sub!.graceEndsAt!)}: o reparo será orçado à parte, com o desconto do plano.
            </p>
          )}
          <section className="card p-6">
            <ActionForm action={openTicketAction} submitLabel="Enviar chamado" doneLabel="Chamado enviado.">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="c-type" className="label">Tipo</label>
                  <select id="c-type" name="type" required defaultValue="CORRECTIVE" className="field">
                    <option value="CORRECTIVE">Reparo (corretiva)</option>
                    <option value="QUESTION">Dúvida</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="c-eq" className="label">Equipamento</label>
                  <select id="c-eq" name="equipmentId" defaultValue="" className="field">
                    <option value="">Não se aplica</option>
                    {equipment.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="c-title" className="label">Título</label>
                <input id="c-title" name="title" required minLength={3} maxLength={120} className="field" />
              </div>
              <div>
                <label htmlFor="c-desc" className="label">O que está acontecendo?</label>
                <textarea id="c-desc" name="description" required minLength={5} maxLength={4000} rows={5} className="field" />
              </div>
              <PhotoInput id="c-photos" />
            </ActionForm>
          </section>
        </>
      )}
    </>
  );
}
