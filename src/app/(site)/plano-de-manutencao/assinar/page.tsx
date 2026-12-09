import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/site/PageIntro";
import { SignupForm } from "@/components/plano/SignupForm";
import { getActiveTiers } from "@/lib/plano/actions";
import { getSettings } from "@/lib/settings";
import { paymentsConfigured } from "@/lib/store-mode";

export const metadata: Metadata = {
  title: "Assinar o Plano de Manutenção",
  robots: { index: false },
  alternates: { canonical: "/plano-de-manutencao/assinar" },
};
export const dynamic = "force-dynamic";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ faixa?: string }> }) {
  const { faixa } = await searchParams;
  const [tiers, settings] = await Promise.all([getActiveTiers(), getSettings()]);
  const enabled = paymentsConfigured() && tiers.length > 0;
  const provider = process.env.PAYMENT_PROVIDER === "mercadopago" ? "mercadopago" : "fake";
  return (
    <>
      <PageIntro crumb="Assinar" title="Assine o Plano de Manutenção" description="Preencha os dados da instituição, escolha a faixa e a forma de pagamento. Leva poucos minutos." />
      <div className="container-site max-w-3xl py-10 md:py-14">
        {enabled ? (
          <SignupForm
            tiers={tiers.map((t) => ({
              slug: t.slug,
              name: t.name,
              equipmentLimit: t.equipmentLimit,
              monthlyCents: t.monthlyCents,
              annualCents: t.annualCents,
              revisionsPerYear: t.revisionsPerYear,
              partsDiscountPercent: t.partsDiscountPercent,
            }))}
            initialTier={tiers.some((t) => t.slug === faixa) ? faixa! : tiers[0].slug}
            termsVersion={settings.planTermsVersion}
            minMonths={settings.planMinMonths}
            maxInstallments={settings.maxInstallments}
            provider={provider}
            publicKey={process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? null}
          />
        ) : (
          <div className="card p-8 text-center">
            <h2 className="text-xl font-bold">A assinatura online ainda não está disponível</h2>
            <p className="mt-2 text-muted">Peça uma proposta e retornamos em até 1 dia útil.</p>
            <Link href="/plano-de-manutencao#proposta" className="btn btn-primary mt-6">
              Pedir proposta
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
