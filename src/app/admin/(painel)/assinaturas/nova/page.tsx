import { AdminTitle } from "@/components/admin/ui";
import { ActionForm } from "@/components/escola/ActionForm";
import { prisma } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { createInvoicedSubscriptionAction } from "@/lib/plano/admin-actions";

export default async function NewInvoicedSubscription() {
  const tiers = await prisma.planTier.findMany({ where: { active: true }, orderBy: { position: "asc" } });
  const due = new Date(Date.now() + 30 * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const f = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={`n-${name}`}>{label}</label>
      <input id={`n-${name}`} name={name} className="field" required={name !== "complement"} {...props} />
    </div>
  );
  return (
    <>
      <AdminTitle title="Nova assinatura faturada" back={{ href: "/admin/assinaturas", label: "Assinaturas" }} />
      <p className="mb-5 max-w-2xl text-sm text-muted">
        Para escolas que pagam o ano por fatura (boleto, Pix ou transferência). O plano nasce ativo, com a fatura anual em aberto, e o responsável recebe o link de acesso por e-mail.
      </p>
      <ActionForm action={createInvoicedSubscriptionAction} successHref="/admin/assinaturas/" submitLabel="Criar assinatura e avisar a escola" doneLabel="Assinatura criada.">
        <div className="grid gap-6 xl:grid-cols-2">
          <section className="card grid gap-4 p-5">
            <h2 className="text-lg font-bold">Instituição</h2>
            {f("name", "Nome da instituição")}
            {f("legalName", "Razão social")}
            {f("cnpj", "CNPJ", { inputMode: "numeric" })}
            <div className="grid gap-4 sm:grid-cols-2">
              {f("cep", "CEP", { inputMode: "numeric" })}
              {f("streetNumber", "Número")}
            </div>
            {f("street", "Rua")}
            {f("complement", "Complemento")}
            <div className="grid gap-4 sm:grid-cols-[1fr_1fr_5rem]">
              {f("district", "Bairro")}
              {f("city", "Cidade")}
              {f("state", "UF", { maxLength: 2 })}
            </div>
          </section>
          <div className="grid content-start gap-6">
            <section className="card grid gap-4 p-5">
              <h2 className="text-lg font-bold">Responsável</h2>
              {f("ownerName", "Nome e sobrenome")}
              {f("ownerEmail", "E-mail", { type: "email" })}
              {f("ownerPhone", "Telefone com DDD", { inputMode: "tel" })}
            </section>
            <section className="card grid gap-4 p-5">
              <h2 className="text-lg font-bold">Plano e fatura</h2>
              <div>
                <label className="label" htmlFor="n-tierId">Faixa</label>
                <select id="n-tierId" name="tierId" className="field" required>
                  {tiers.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} · até {t.equipmentLimit} equipamentos · {formatBRL(t.annualCents)}/ano</option>
                  ))}
                </select>
              </div>
              {f("dueAt", "Vencimento da fatura", { type: "date", defaultValue: due })}
            </section>
          </div>
        </div>
      </ActionForm>
    </>
  );
}
