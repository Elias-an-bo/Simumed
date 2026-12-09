import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/escola/ActionForm";
import { ConfirmButton } from "@/components/escola/ConfirmButton";
import { EquipmentFields } from "@/components/escola/EquipmentFields";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { archiveEquipmentAction, updateEquipmentAction } from "@/lib/escola/actions";
import { fmtDate } from "@/lib/escola/format";
import { writeBlock } from "@/lib/escola/guard";
import { getCurrentSubscription, getEquipment } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";
import { formatBRL } from "@/lib/money";
import { EQUIPMENT_STATUS_LABEL, EQUIPMENT_TYPE_LABEL, SERVICE_TYPE_LABEL } from "@/lib/plano/labels";

export const metadata: Metadata = { title: "Equipamento — área da escola", robots: { index: false } };

type Part = { description: string; fullCents: number; discountedCents: number };
const asParts = (j: unknown): Part[] => (Array.isArray(j) ? (j as Part[]) : []);

export default async function EquipamentoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { institution } = await requireSchool();
  const [equipment, sub] = await Promise.all([getEquipment(institution.id, id), getCurrentSubscription(institution.id)]);
  if (!equipment) notFound();
  const archived = equipment.archivedAt != null;
  const editable = !archived && writeBlock(sub) == null;
  return (
    <>
      <Link href="/area-da-escola/equipamentos" className="text-sm text-muted hover:text-brand">← Equipamentos</Link>
      <h1 className="mt-1 text-2xl font-bold sm:text-[28px]">{equipment.name}</h1>
      <p className="mt-1 text-muted">
        {EQUIPMENT_TYPE_LABEL[equipment.type]} · {archived ? `Arquivado em ${fmtDate(equipment.archivedAt!)}` : EQUIPMENT_STATUS_LABEL[equipment.status]} · coberto desde {fmtDate(equipment.coveredSince)}
      </p>
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>

      {editable ? (
        <section className="card p-6">
          <h2 className="text-lg font-bold">Dados do equipamento</h2>
          <div className="mt-4">
            <ActionForm action={updateEquipmentAction.bind(null, equipment.id)} submitLabel="Salvar">
              <EquipmentFields equipment={equipment} idPrefix="edit" />
            </ActionForm>
          </div>
          <div className="mt-6 border-t border-line pt-4">
            <ConfirmButton
              action={archiveEquipmentAction.bind(null, equipment.id)}
              label="Arquivar equipamento"
              confirm="Arquivar este equipamento? Ele libera uma vaga na sua faixa e o histórico continua guardado."
              redirectTo="/area-da-escola/equipamentos"
            />
          </div>
        </section>
      ) : (
        <dl className="card grid gap-3 p-6 text-sm sm:grid-cols-2">
          {[["Marca", equipment.brand], ["Modelo", equipment.model], ["Número de série", equipment.serialNumber], ["Local", equipment.location]].map(([k, v]) => (
            <div key={k}>
              <dt className="text-muted">{k}</dt>
              <dd className="font-semibold text-ink">{v || "—"}</dd>
            </div>
          ))}
        </dl>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-bold">Histórico de atendimentos</h2>
        {equipment.records.length === 0 ? (
          <p className="card mt-3 p-6 text-muted">Nenhum atendimento registrado ainda.</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {equipment.records.map((r) => {
              const parts = asParts(r.parts);
              return (
                <li key={r.id} className="card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{SERVICE_TYPE_LABEL[r.type]} · {fmtDate(r.performedAt)}</span>
                    <span className="text-sm text-muted">Técnico: {r.technician}</span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-sm">{r.description}</p>
                  {(parts.length > 0 || r.laborReferenceCents > 0) && (
                    <ul className="num mt-2 text-sm text-muted">
                      <li>Mão de obra (referência, sem cobrança): {formatBRL(r.laborReferenceCents)}</li>
                      {parts.map((p, i) => (
                        <li key={i}>
                          {p.description}: {formatBRL(p.discountedCents)} <span className="line-through">{formatBRL(p.fullCents)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
