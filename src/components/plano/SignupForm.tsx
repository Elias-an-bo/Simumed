"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { CardForm, type CardResult } from "@/components/checkout/CardForm";
import { isValidCNPJ } from "@/lib/documents";
import { formatBRL } from "@/lib/money";
import { InvoicePay } from "./InvoicePay";

export interface TierView {
  slug: string;
  name: string;
  equipmentLimit: number;
  monthlyCents: number;
  annualCents: number;
  revisionsPerYear: number;
  partsDiscountPercent: number;
}

type Billing = "MONTHLY_CARD" | "ANNUAL";
const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
const STEPS = ["Dados", "Faixa e cobrança", "Termos", "Pagamento"] as const;

const maskPhone = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};
const maskCnpj = (v: string) =>
  v.replace(/\D/g, "").slice(0, 14).replace(/(\d{2})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1/$2").replace(/(\d{4})(\d{1,2})$/, "$1-$2");
const maskCep = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

type Data = {
  instName: string; legalName: string; cnpj: string; cep: string; street: string; streetNumber: string;
  complement: string; district: string; city: string; state: string; ownerName: string; ownerEmail: string; ownerPhone: string;
};
const EMPTY: Data = {
  instName: "", legalName: "", cnpj: "", cep: "", street: "", streetNumber: "", complement: "", district: "", city: "", state: "",
  ownerName: "", ownerEmail: "", ownerPhone: "",
};
/** Campo do formulário → caminho do erro devolvido pelo servidor. */
const ERROR_PATH: Record<keyof Data, string> = {
  instName: "institution.name", legalName: "institution.legalName", cnpj: "institution.cnpj", cep: "institution.cep",
  street: "institution.street", streetNumber: "institution.streetNumber", complement: "institution.complement",
  district: "institution.district", city: "institution.city", state: "institution.state",
  ownerName: "owner.name", ownerEmail: "owner.email", ownerPhone: "owner.phone",
};
const stepOfError = (path: string) => (path.startsWith("institution.") || path.startsWith("owner.") ? 1 : path === "acceptTerms" ? 3 : 2);

export function SignupForm({
  tiers,
  initialTier,
  termsVersion,
  minMonths,
  maxInstallments,
  provider,
  publicKey,
}: {
  tiers: TierView[];
  initialTier: string;
  termsVersion: string;
  minMonths: number;
  maxInstallments: number;
  provider: string;
  publicKey: string | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [d, setD] = useState<Data>(EMPTY);
  const [tierSlug, setTierSlug] = useState(initialTier);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [accept, setAccept] = useState(false);
  const [trap, setTrap] = useState(""); // campo-isca: pessoas não veem
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  /** Sempre o que o servidor respondeu por último: um novo envio dos dados substitui o anterior. */
  const [sub, setSub] = useState<{ subscriptionId: string; accessToken: string; invoiceId: string | null; sig: string } | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const tier = tiers.find((t) => t.slug === tierSlug) ?? tiers[0];
  const set = (k: keyof Data, mask?: (v: string) => string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setD((cur) => ({ ...cur, [k]: mask ? mask(e.target.value) : e.target.value }));

  useEffect(() => {
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [step]);

  // endereço pelo CEP (ViaCEP, no navegador)
  const cepDigits = d.cep.replace(/\D/g, "");
  useEffect(() => {
    if (cepDigits.length !== 8) return;
    let cancelled = false;
    fetch(`https://viacep.com.br/ws/${cepDigits}/json/`)
      .then((r) => r.json())
      .then((a) => {
        if (cancelled || a.erro) return;
        setD((cur) => ({
          ...cur,
          street: cur.street || a.logradouro || "",
          district: cur.district || a.bairro || "",
          city: cur.city || a.localidade || "",
          state: cur.state || a.uf || "",
        }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cepDigits]);

  const err = (k: keyof Data) => errors[ERROR_PATH[k]];
  const input = (k: keyof Data, id: string, label: string, p: Partial<React.InputHTMLAttributes<HTMLInputElement>> & { mask?: (v: string) => string; optional?: boolean; className?: string } = {}) => {
    const { mask, optional, className = "", ...rest } = p;
    return (
      <div className={className}>
        <label htmlFor={id} className="label">
          {label} {!optional && <span className="text-danger" aria-hidden>*</span>}
        </label>
        <input
          id={id}
          className="field"
          value={d[k]}
          onChange={set(k, mask)}
          required={!optional}
          aria-invalid={err(k) ? true : undefined}
          aria-describedby={err(k) ? `${id}-e` : undefined}
          {...rest}
        />
        {err(k) && (
          <p id={`${id}-e`} className="mt-1 text-sm text-danger">
            {err(k)}
          </p>
        )}
      </div>
    );
  };

  function nextFromData(e: React.FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!isValidCNPJ(d.cnpj)) local["institution.cnpj"] = "CNPJ inválido.";
    if (d.cep.replace(/\D/g, "").length !== 8) local["institution.cep"] = "CEP inválido.";
    const ph = d.ownerPhone.replace(/\D/g, "").length;
    if (ph < 10) local["owner.phone"] = "Informe um telefone com DDD.";
    if (d.ownerName.trim().split(/\s+/).length < 2) local["owner.name"] = "Informe nome e sobrenome do responsável.";
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length === 0) setStep(2);
  }

  function nextFromBilling(e: React.FormEvent) {
    e.preventDefault();
    if (!billing) return setErrors({ billing: "Escolha a forma de pagamento." });
    setErrors({});
    setStep(3);
  }

  const payload = () => ({
    tierSlug,
    billing,
    institution: {
      name: d.instName, legalName: d.legalName, cnpj: d.cnpj, cep: d.cep, street: d.street, streetNumber: d.streetNumber,
      complement: d.complement, district: d.district, city: d.city, state: d.state,
    },
    owner: { name: d.ownerName, email: d.ownerEmail, phone: d.ownerPhone },
    acceptTerms: accept,
  });

  async function submitData(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    if (!accept) return setErrors({ acceptTerms: "É preciso aceitar os termos do plano." });
    const body = payload();
    const sig = JSON.stringify(body);
    // nada mudou desde o último envio: segue com a assinatura que o servidor já criou
    if (sub && sub.sig === sig) {
      setErrors({});
      return setStep(4);
    }
    inFlight.current = true;
    setPending(true);
    setErrors({});
    setFormError(null);
    try {
      const r = await fetch("/api/plano/assinar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "dados", ...body, website: trap }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string>; subscriptionId?: string; accessToken?: string; invoiceId?: string | null };
      if (!r.ok || !j.subscriptionId || !j.accessToken) {
        setSub(null);
        setFormError(j.error ?? "Não foi possível concluir o cadastro agora.");
        if (j.fields) {
          setErrors(j.fields);
          setStep(Math.min(...Object.keys(j.fields).map(stepOfError)));
        }
        return;
      }
      // sempre o id e o token da resposta mais recente (o servidor substitui a tentativa anterior)
      setSub({ subscriptionId: j.subscriptionId, accessToken: j.accessToken, invoiceId: j.invoiceId ?? null, sig });
      setStep(4);
    } catch {
      setFormError("Sem conexão. Verifique a internet e tente de novo.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const pronto = (s: { subscriptionId: string; accessToken: string }) =>
    router.push(`/plano-de-manutencao/pronto?a=${encodeURIComponent(s.subscriptionId)}&t=${encodeURIComponent(s.accessToken)}`);

  async function payCard(card: CardResult) {
    if (!sub || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFormError(null);
    try {
      const r = await fetch("/api/plano/assinar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "cartao", subscriptionId: sub.subscriptionId, accessToken: sub.accessToken, token: card.token }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; status?: string; message?: string | null; awaiting?: boolean };
      if (!r.ok) return setFormError(j.error ?? "Não foi possível processar o pagamento agora.");
      if (j.status === "ACTIVE" || j.awaiting) return pronto(sub);
      setFormError(j.message ?? "Cartão recusado. Confira os dados ou use outro cartão.");
    } catch {
      setFormError("Sem conexão. Verifique a internet e tente de novo.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const price = billing === "ANNUAL" ? tier.annualCents : tier.monthlyCents;

  return (
    <div ref={topRef} className="scroll-mt-24">
      <ol className="mb-6 grid grid-cols-4 gap-2" aria-label="Etapas da assinatura">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-col gap-2" aria-current={step === i + 1 ? "step" : undefined}>
            <span className={`h-1.5 rounded-full ${i + 1 <= step ? "bg-brand" : "bg-line"}`} />
            <span className={`text-xs sm:text-sm ${i + 1 <= step ? "font-semibold text-ink" : "text-muted"}`}>{s}</span>
          </li>
        ))}
      </ol>

      {formError && (
        <p role="alert" className="mb-4 rounded-[var(--radius-control)] bg-[#fdecec] p-3 text-sm text-danger">
          {formError}
        </p>
      )}

      {step === 1 && (
        <form className="card grid gap-5 p-6 md:p-8" onSubmit={nextFromData}>
          <h2 className="text-xl font-bold">Dados da instituição</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {input("instName", "s-inst-name", "Nome da instituição", { autoComplete: "organization", maxLength: 120 })}
            {input("legalName", "s-inst-legal", "Razão social", { maxLength: 160 })}
            {input("cnpj", "s-cnpj", "CNPJ", { inputMode: "numeric", mask: maskCnpj })}
            {input("cep", "s-cep", "CEP", { inputMode: "numeric", autoComplete: "postal-code", mask: maskCep })}
            {input("street", "s-street", "Rua", { autoComplete: "address-line1", maxLength: 160, className: "sm:col-span-2" })}
            {input("streetNumber", "s-number", "Número", { maxLength: 20 })}
            {input("complement", "s-complement", "Complemento", { optional: true, maxLength: 80 })}
            {input("district", "s-district", "Bairro", { maxLength: 80 })}
            {input("city", "s-city", "Cidade", { autoComplete: "address-level2", maxLength: 80 })}
            <div>
              <label htmlFor="s-state" className="label">
                UF <span className="text-danger" aria-hidden>*</span>
              </label>
              <select id="s-state" className="field" value={d.state} onChange={set("state")} required aria-invalid={err("state") ? true : undefined}>
                <option value="">—</option>
                {UFS.map((uf) => (
                  <option key={uf}>{uf}</option>
                ))}
              </select>
              {err("state") && <p className="mt-1 text-sm text-danger">{err("state")}</p>}
            </div>
          </div>
          <h2 className="mt-2 text-xl font-bold">Responsável pelo plano</h2>
          <p className="-mt-3 text-sm text-muted">Esta pessoa recebe o link de acesso à área da escola e os avisos do plano.</p>
          <div className="grid gap-5 sm:grid-cols-2">
            {input("ownerName", "s-owner-name", "Nome e sobrenome", { autoComplete: "name", maxLength: 120, className: "sm:col-span-2" })}
            {input("ownerEmail", "s-owner-email", "E-mail", { type: "email", autoComplete: "email", inputMode: "email" })}
            {input("ownerPhone", "s-owner-phone", "Telefone / WhatsApp", { autoComplete: "tel", inputMode: "tel", mask: maskPhone })}
          </div>
          <div className="flex justify-end">
            <button type="submit" className="btn btn-primary h-12 px-6">
              Continuar
            </button>
          </div>
        </form>
      )}

      {step === 2 && (
        <form className="card grid gap-6 p-6 md:p-8" onSubmit={nextFromBilling}>
          <fieldset>
            <legend className="text-xl font-bold">Faixa do plano</legend>
            <div className="mt-4 grid gap-3">
              {tiers.map((t) => (
                <label key={t.slug} className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-line p-4 has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
                  <input type="radio" name="faixa" className="mt-1" checked={t.slug === tierSlug} onChange={() => setTierSlug(t.slug)} />
                  <span>
                    <span className="block font-semibold text-ink">{t.name}</span>
                    <span className="block text-sm text-muted">
                      Até {t.equipmentLimit} equipamentos · {t.revisionsPerYear} revisões por ano · {t.partsDiscountPercent}% de desconto em peças
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-xl font-bold">Como prefere pagar</legend>
            <div className="mt-4 grid gap-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-line p-4 has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
                <input type="radio" name="cobranca" className="mt-1" checked={billing === "MONTHLY_CARD"} onChange={() => setBilling("MONTHLY_CARD")} />
                <span>
                  <span className="block font-semibold text-ink">
                    Mensal no cartão — <span className="num">{formatBRL(tier.monthlyCents)}</span> por mês
                  </span>
                  <span className="block text-sm text-muted">Cobrança automática todo mês. Permanência mínima de {minMonths} meses.</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-line p-4 has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
                <input type="radio" name="cobranca" className="mt-1" checked={billing === "ANNUAL"} onChange={() => setBilling("ANNUAL")} />
                <span>
                  <span className="block font-semibold text-ink">
                    Anual — <span className="num">{formatBRL(tier.annualCents)}</span> por ano
                  </span>
                  <span className="block text-sm text-muted">Pague com Pix, boleto ou cartão. Enviamos a fatura da renovação 30 dias antes do fim.</span>
                </span>
              </label>
            </div>
            {errors.billing && <p className="mt-2 text-sm text-danger">{errors.billing}</p>}
          </fieldset>
          <div className="flex items-center justify-between">
            <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>
              <ArrowLeft className="size-4" aria-hidden /> Voltar
            </button>
            <button type="submit" className="btn btn-primary h-12 px-6">
              Continuar
            </button>
          </div>
        </form>
      )}

      {step === 3 && billing && (
        <form className="card grid gap-5 p-6 md:p-8" onSubmit={submitData}>
          <h2 className="text-xl font-bold">Confira e aceite os termos</h2>
          <dl className="num grid gap-2 rounded-[var(--radius-control)] bg-surface p-4 text-[15px]">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Faixa</dt>
              <dd className="font-semibold text-ink">{tier.name}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Cobrança</dt>
              <dd>{billing === "ANNUAL" ? "Anual" : "Mensal no cartão"}</dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-line pt-2 text-lg font-bold text-ink">
              <dt>{billing === "ANNUAL" ? "Total do ano" : "Valor mensal"}</dt>
              <dd>{formatBRL(price)}</dd>
            </div>
          </dl>
          <label className="flex items-start gap-3 text-[15px]">
            <input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
            <span>
              Li e aceito os termos do Plano de Manutenção (versão {termsVersion}).{" "}
              <Link href="/plano-de-manutencao/termos" target="_blank" className="text-brand underline">
                Ler os termos
              </Link>
            </span>
          </label>
          {errors.acceptTerms && <p className="-mt-3 text-sm text-danger">{errors.acceptTerms}</p>}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="s-website">Não preencha este campo</label>
            <input id="s-website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
          </div>
          <div className="flex items-center justify-between">
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setStep(2)}>
              <ArrowLeft className="size-4" aria-hidden /> Voltar
            </button>
            <button type="submit" className="btn btn-primary h-12 px-6" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Ir para o pagamento
            </button>
          </div>
        </form>
      )}

      {step === 4 && sub && billing && (
        <section className="card p-6 md:p-8">
          <h2 className="text-xl font-bold">Pagamento</h2>
          <p className="mt-1 text-[15px] text-muted">
            Plano {tier.name} · {billing === "ANNUAL" ? "anual" : "mensal"}
          </p>
          <div className="mt-5">
            {billing === "MONTHLY_CARD" ? (
              <>
                <p className="mb-4 text-[15px] text-muted">
                  Primeira cobrança de <strong className="num text-ink">{formatBRL(tier.monthlyCents)}</strong> agora e as próximas todo mês, no mesmo cartão.
                </p>
                <CardForm
                  provider={provider}
                  publicKey={publicKey}
                  amountCents={tier.monthlyCents}
                  maxInstallments={1}
                  email={d.ownerEmail}
                  disabled={pending}
                  onSubmit={payCard}
                />
              </>
            ) : sub.invoiceId ? (
              <InvoicePay
                invoiceId={sub.invoiceId}
                accessToken={sub.accessToken}
                amountCents={tier.annualCents}
                provider={provider}
                publicKey={publicKey}
                maxInstallments={maxInstallments}
                email={d.ownerEmail}
                onDone={() => pronto(sub)}
              />
            ) : (
              <p role="alert" className="text-sm text-danger">
                Não encontramos a fatura desta assinatura. Volte e tente de novo.
              </p>
            )}
          </div>
          <button type="button" className="btn btn-ghost mt-6" disabled={pending} onClick={() => setStep(3)}>
            <ArrowLeft className="size-4" aria-hidden /> Alterar dados ou faixa
          </button>
        </section>
      )}
    </div>
  );
}
