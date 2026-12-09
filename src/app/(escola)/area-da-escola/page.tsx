import type { Metadata } from "next";
import Link from "next/link";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { fmtDate } from "@/lib/escola/format";
import { getOverview } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";
import { formatBRL } from "@/lib/money";
import { BILLING_LABEL, SUBSCRIPTION_STATUS_LABEL } from "@/lib/plano/labels";

export const metadata: Metadata = { title: "Área da escola", robots: { index: false } };

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="num mt-1 text-2xl font-bold text-ink">{value}</p>
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
    </div>
  );
}

export default async function InicioPage() {
  const session = await requireSchool();
  const now = new Date();
  const o = await getOverview(session.institution.id, now);
  const sub = o.subscription;
  return (
    <>
      <h1 className="text-2xl font-bold sm:text-[28px]">Olá, {session.user.name.split(" ")[0]}</h1>
      <p className="mt-1 text-muted">{session.institution.name}</p>
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Stat
          label="Situação do plano"
          value={sub ? `${sub.tierName} · ${SUBSCRIPTION_STATUS_LABEL[sub.status]}` : SUBSCRIPTION_STATUS_LABEL.PENDING}
          hint={
            sub
              ? `${BILLING_LABEL[sub.billing]}${sub.currentPeriodEnd ? ` · vigente até ${fmtDate(sub.currentPeriodEnd)}` : ""}`
              : "Conclua o pagamento para ativar."
          }
        />
        <Stat
          label="Próxima revisão preventiva"
          value={o.nextRevision ? fmtDate(o.nextRevision) : "A combinar"}
          hint={
            <>
              {!o.nextRevision && "A Simumed vai entrar em contato para agendar a próxima revisão."}
              {o.revisionsPending > 0 && (
                <span className="block">
                  {o.revisionsPending === 1 ? "1 revisão pendente" : `${o.revisionsPending} revisões pendentes`} neste ano de contrato.
                </span>
              )}
            </>
          }
        />
        <Stat label="Chamados abertos" value={o.openTickets} />
        <Stat label="Economia no ano" value={formatBRL(o.yearSavingsCents)} hint="Mão de obra e desconto em peças no ano de contrato atual." />
        <Stat
          label="Equipamentos cobertos"
          value={`${o.equipmentCount} de ${o.equipmentLimit}`}
          hint={<Link href="/area-da-escola/equipamentos" className="text-brand hover:underline">Ver equipamentos</Link>}
        />
      </div>
    </>
  );
}
