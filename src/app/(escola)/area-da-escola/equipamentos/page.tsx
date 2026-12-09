import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/escola/ActionForm";
import { EquipmentFields } from "@/components/escola/EquipmentFields";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { addEquipmentAction } from "@/lib/escola/actions";
import { fmtDate } from "@/lib/escola/format";
import { getCurrentSubscription, listEquipment } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";
import { EQUIPMENT_STATUS_LABEL, EQUIPMENT_TYPE_LABEL } from "@/lib/plano/labels";
import { writeBlock } from "@/lib/escola/guard";

export const metadata: Metadata = { title: "Equipamentos — área da escola", robots: { index: false } };

export default async function EquipamentosPage() {
  const { institution } = await requireSchool();
  const [sub, active, archived] = await Promise.all([
    getCurrentSubscription(institution.id),
    listEquipment(institution.id, {}),
    listEquipment(institution.id, { archived: true }),
  ]);
  const blocked = writeBlock(sub) != null;
  return (
    <>
      <h1 className="text-2xl font-bold sm:text-[28px]">Equipamentos</h1>
      <p className="mt-1 text-muted">
        {active.length} de {sub?.equipmentLimit ?? 0} equipamentos cobertos.
      </p>
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>

      {active.length === 0 ? (
        <p className="card p-6 text-muted">Nenhum equipamento cadastrado ainda.</p>
      ) : (
        <ul className="grid gap-3">
          {active.map((e) => (
            <li key={e.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <Link href={`/area-da-escola/equipamentos/${e.id}`} className="font-semibold text-ink hover:text-brand">
                  {e.name}
                </Link>
                <p className="text-sm text-muted">
                  {EQUIPMENT_TYPE_LABEL[e.type]}
                  {e.brand ? ` · ${e.brand}` : ""}
                  {e.model ? ` ${e.model}` : ""}
                  {e.location ? ` · ${e.location}` : ""}
                </p>
              </div>
              <span className="badge bg-brand-soft text-brand">{EQUIPMENT_STATUS_LABEL[e.status]}</span>
            </li>
          ))}
        </ul>
      )}

      {!blocked && (
        <section className="card mt-8 p-6">
          <h2 className="text-lg font-bold">Adicionar equipamento</h2>
          <div className="mt-4">
            <ActionForm action={addEquipmentAction} submitLabel="Adicionar equipamento" resetOnSuccess>
              <EquipmentFields idPrefix="novo" />
            </ActionForm>
          </div>
        </section>
      )}

      {archived.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-bold">Arquivados</h2>
          <p className="text-sm text-muted">Só para consulta; o histórico de atendimentos continua guardado.</p>
          <ul className="mt-3 grid gap-3">
            {archived.map((e) => (
              <li key={e.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <Link href={`/area-da-escola/equipamentos/${e.id}`} className="font-semibold text-ink hover:text-brand">
                  {e.name}
                </Link>
                <span className="text-sm text-muted">Arquivado em {fmtDate(e.archivedAt!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
