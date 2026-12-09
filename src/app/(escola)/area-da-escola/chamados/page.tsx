import type { Metadata } from "next";
import Link from "next/link";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { listTickets } from "@/lib/escola/chamados";
import { fmtDate } from "@/lib/escola/format";
import { writeBlock } from "@/lib/escola/guard";
import { getCurrentSubscription } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";
import { TICKET_STATUS_LABEL, TICKET_TYPE_LABEL } from "@/lib/plano/labels";

export const metadata: Metadata = { title: "Chamados — área da escola", robots: { index: false } };

export default async function ChamadosPage() {
  const { institution } = await requireSchool();
  const [sub, tickets] = await Promise.all([getCurrentSubscription(institution.id), listTickets(institution.id)]);
  const blocked = writeBlock(sub) != null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-[28px]">Chamados</h1>
          <p className="mt-1 text-muted">Pedidos de reparo e dúvidas sobre os seus equipamentos. Respondemos em 1 dia útil.</p>
        </div>
        {!blocked && <Link href="/area-da-escola/chamados/novo" className="btn btn-primary h-11 px-5">Abrir chamado</Link>}
      </div>
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>
      {tickets.length === 0 ? (
        <p className="card p-6 text-muted">Nenhum chamado aberto ainda.</p>
      ) : (
        <ul className="grid gap-3">
          {tickets.map((t) => (
            <li key={t.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <Link href={`/area-da-escola/chamados/${t.number}`} className="font-semibold text-ink hover:text-brand">
                  Nº {t.number} · {t.title}
                </Link>
                <p className="text-sm text-muted">
                  {TICKET_TYPE_LABEL[t.type]}
                  {t.equipment ? ` · ${t.equipment.name}` : ""} · aberto em {fmtDate(t.createdAt)}
                </p>
              </div>
              <span className="badge bg-brand-soft text-brand">{TICKET_STATUS_LABEL[t.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
