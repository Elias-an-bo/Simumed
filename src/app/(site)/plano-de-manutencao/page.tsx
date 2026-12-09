import type { Metadata } from "next";
import Link from "next/link";
import { Check, ClipboardList, MessageSquareText, ShieldCheck, Wrench, X } from "lucide-react";
import { RequestForm } from "@/components/forms/RequestForm";
import { ContactAside } from "@/components/site/ContactAside";
import { PageIntro } from "@/components/site/PageIntro";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { getActiveTiers } from "@/lib/plano/actions";
import { formatBRL } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { paymentsConfigured } from "@/lib/store-mode";

export const metadata: Metadata = {
  title: "Plano de Manutenção",
  description: "Revisões preventivas e reparos corretivos dos equipamentos do seu laboratório, com chamados pela área da escola e resposta em 1 dia útil.",
  alternates: { canonical: "/plano-de-manutencao" },
};
export const revalidate = 60;

export default async function PlanPage() {
  const [tiers, s] = await Promise.all([getActiveTiers(), getSettings()]);
  const canSubscribe = paymentsConfigured();
  const maxLimit = tiers.reduce((m, t) => Math.max(m, t.equipmentLimit), 0);
  const faqs: [string, string][] = [
    ["Como funciona a carência?", `Os reparos corretivos passam a ser cobertos ${s.planGraceDays} dias depois da ativação. Desde o primeiro dia você já cadastra equipamentos e abre chamados.`],
    ["Peças e frete estão incluídos?", "Não. A faixa dá desconto nas peças; peças e frete são cobrados à parte, com orçamento antes de qualquer serviço."],
    ["Posso cancelar?", `O plano mensal pode ser cancelado pelo responsável depois da permanência mínima de ${s.planMinMonths} meses. O plano anual vale pelo ano pago.`],
    ["Como é a renovação do plano anual?", "Enviamos a fatura 30 dias antes do fim do período e um lembrete 7 dias antes. Você paga com Pix, boleto ou cartão."],
    ["Atendem minha cidade?", `O plano atende a região ${s.serviceRegionLabel}. Fora dela, peça uma proposta e avaliamos.`],
    ["Quanto tempo leva para responderem um chamado?", "Respondemos em até 1 dia útil."],
  ];
  return (
    <>
      <PageIntro
        crumb="Plano de manutenção"
        eyebrow="Para laboratórios e centros de simulação"
        title="Plano de Manutenção Simumed"
        description="Revisões preventivas e reparos dos seus simuladores, modelos anatômicos e microscópios, com chamados pela área da escola e resposta em até 1 dia útil."
      />

      <section className="container-site py-12 md:py-16">
        <SectionHeading eyebrow="Faixas" title="Escolha pelo tamanho do seu laboratório" />
        <ul className="mt-8 grid gap-5 md:grid-cols-3">
          {tiers.map((t) => (
            <li key={t.id} className="card flex flex-col p-6">
              <h3 className="text-xl font-bold">{t.name}</h3>
              <p className="mt-1 text-sm text-muted">Até {t.equipmentLimit} equipamentos</p>
              <p className="num mt-5 text-[32px] font-bold leading-none text-ink">
                {formatBRL(t.monthlyCents)}
                <span className="text-base font-medium text-muted"> /mês</span>
              </p>
              <p className="num mt-1 text-sm text-muted">ou {formatBRL(t.annualCents)} por ano</p>
              <ul className="mt-5 space-y-2 text-[15px]">
                <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {t.revisionsPerYear} revisões preventivas por ano</li>
                <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> Reparos corretivos após a carência</li>
                <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {t.partsDiscountPercent}% de desconto em peças</li>
              </ul>
              <div className="mt-auto flex flex-col gap-2 pt-6">
                {canSubscribe && (
                  <Link href={`/plano-de-manutencao/assinar?faixa=${t.slug}`} className="btn btn-primary" aria-label={`Assinar a faixa ${t.name}`}>
                    Assinar
                  </Link>
                )}
                <Link href="/plano-de-manutencao#proposta" className={`btn ${canSubscribe ? "btn-secondary" : "btn-primary"}`}>
                  Pedir proposta
                </Link>
              </div>
            </li>
          ))}
        </ul>
        {maxLimit > 0 && (
          <p className="mt-6 text-[15px] text-muted">
            Mais de {maxLimit} equipamentos?{" "}
            <Link href="/plano-de-manutencao#proposta" className="font-semibold text-brand underline">
              Peça uma proposta
            </Link>
            .
          </p>
        )}
      </section>

      <section className="bg-surface py-12 md:py-16">
        <div className="container-site grid gap-8 lg:grid-cols-2">
          <div className="card p-6">
            <h2 className="flex items-center gap-2 text-xl font-bold"><ShieldCheck className="size-5 text-brand" aria-hidden /> O que está incluído</h2>
            <ul className="mt-4 space-y-3 text-[15px]">
              {[
                [Wrench, "Revisões preventivas e reparos corretivos dos equipamentos cadastrados"],
                [ClipboardList, "Cadastro e histórico dos equipamentos na área da escola"],
                [MessageSquareText, `Chamados com fotos e resposta em até 1 dia útil`],
              ].map(([Icon, text]) => {
                const I = Icon as typeof Wrench;
                return (
                  <li key={text as string} className="flex gap-3"><I className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden /> {text as string}</li>
                );
              })}
            </ul>
          </div>
          <div className="card p-6">
            <h2 className="flex items-center gap-2 text-xl font-bold"><X className="size-5 text-danger" aria-hidden /> O que não está incluído</h2>
            <ul className="mt-4 space-y-3 text-[15px] text-text">
              <li>Peças, exceto o desconto em peças da sua faixa.</li>
              <li>Frete de equipamentos e peças.</li>
              <li>Atendimento fora da região {s.serviceRegionLabel}.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="container-site py-12 md:py-16">
        <SectionHeading eyebrow="Regras" title="Combinados do plano" />
        <ul className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            ["Carência", `${s.planGraceDays} dias para reparos corretivos, a partir da ativação.`],
            ["Permanência", `${s.planMinMonths} meses no plano mensal. O plano anual vale pelo ano pago.`],
            ["Região", `Atendimento em ${s.serviceRegionLabel}.`],
            ["Peças e frete", "Cobrados à parte, com orçamento antes. A faixa dá desconto nas peças."],
          ].map(([t, d]) => (
            <li key={t} className="card p-5">
              <p className="font-semibold text-ink">{t}</p>
              <p className="mt-1 text-[15px] text-muted">{d}</p>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted">
          Leia os <Link href="/plano-de-manutencao/termos" className="text-brand underline">termos do plano</Link> completos antes de assinar.
        </p>
      </section>

      <section className="bg-surface py-12 md:py-16">
        <div className="container-site">
          <SectionHeading title="Perguntas frequentes" />
          <div className="mt-8 max-w-3xl divide-y divide-line rounded-[var(--radius-card)] border border-line bg-white">
            {faqs.map(([q, a]) => (
              <details key={q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink">
                  {q}
                  <span className="text-xl text-brand transition-transform group-open:rotate-45" aria-hidden>+</span>
                </summary>
                <p className="mt-3 text-[15px] text-muted">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="proposta" className="container-site grid scroll-mt-24 gap-8 py-12 md:py-16 lg:grid-cols-[1fr_340px]">
        <div>
          <h2 className="mb-2 text-2xl font-bold">Pedir proposta</h2>
          <p className="mb-6 text-muted">Conte o tamanho do seu laboratório e retornamos em até 1 dia útil.</p>
          <RequestForm type="MAINTENANCE_PLAN" submitLabel="Pedir proposta" />
        </div>
        <aside className="lg:pt-14">
          <ContactAside title="Fale com a gente" />
        </aside>
      </section>
    </>
  );
}
