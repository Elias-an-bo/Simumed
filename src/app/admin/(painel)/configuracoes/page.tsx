import { AdminTitle, Notice } from "@/components/admin/ui";
import { ActionForm } from "@/components/escola/ActionForm";
import { savePlanTiersAction } from "@/lib/plano/admin-actions";
import { prisma } from "@/lib/db";
import { formatDocument } from "@/lib/documents";
import { changePasswordAction, saveSettingsAction, sendTestEmailAction } from "../../actions";

const MSG: Record<string, string> = { senha: "Senha atual incorreta.", "senha-curta": "A nova senha precisa ter pelo menos 10 caracteres." };

export default async function SettingsAdmin({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; email?: string; para?: string; motivo?: string }> }) {
  const sp = await searchParams;
  const s = await prisma.settings.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } });
  const tiers = await prisma.planTier.findMany({ orderBy: { position: "asc" } });
  const f = (name: string, label: string, value: string | number | null, hint?: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={`s-${name}`}>{label}</label>
      <input id={`s-${name}`} name={name} defaultValue={value ?? ""} className="field" {...props} />
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
  return (
    <>
      <AdminTitle title="Configurações" />
      {sp.ok === "1" && <Notice>Configurações salvas.</Notice>}
      {sp.ok === "senha" && <Notice>Senha alterada.</Notice>}
      {sp.erro && <Notice kind="error">{MSG[sp.erro] ?? "Erro."}</Notice>}
      {sp.email === "ok" && <Notice>E-mail de teste enviado para {sp.para}. Confira a caixa de entrada (e o spam).</Notice>}
      {sp.email === "erro" && <Notice kind="error">Falha ao enviar o e-mail de teste: {(sp.motivo ?? "").slice(0, 400)}</Notice>}
      <form action={saveSettingsAction} className="grid gap-6 xl:grid-cols-2">
        <section className="card grid gap-4 p-5">
          <h2 className="text-lg font-bold">Empresa (aparece no rodapé e nas políticas)</h2>
          {f("companyName", "Nome fantasia", s.companyName)}
          {f("legalName", "Razão social", s.legalName, "Obrigatório para lojas online (Decreto 7.962/2013)")}
          {f("cnpj", "CNPJ", s.cnpj ? formatDocument(s.cnpj) : "")}
          {f("address", "Endereço comercial", s.address, "Rua, número, cidade/UF — pode ser endereço comercial ou caixa postal")}
          {f("whatsapp", "WhatsApp", s.whatsapp, "Com DDD. Ativa o botão de WhatsApp no site")}
          {f("phone", "Telefone", s.phone)}
          {f("email", "E-mail de atendimento", s.email, "Também recebe os avisos de vendas e orçamentos")}
          {f("instagram", "Instagram", s.instagram, "Só o usuário, sem @")}
        </section>
        <section className="card grid content-start gap-4 p-5">
          <h2 className="text-lg font-bold">Vendas e frete</h2>
          {f("originCep", "CEP de onde os produtos saem", s.originCep, "Usado no cálculo do frete pelo Melhor Envio", { inputMode: "numeric" })}
          {f("handlingDays", "Dias para preparar o envio", s.handlingDays, "Somado ao prazo da transportadora", { inputMode: "numeric" })}
          {f("defaultMarkupPercent", "Margem padrão sobre o custo (%)", s.defaultMarkupPercent, "Mudar aqui recalcula os preços que não têm margem própria", { inputMode: "decimal" })}
          {f("pixDiscountPercent", "Desconto no Pix (%)", s.pixDiscountPercent, undefined, { inputMode: "decimal" })}
          {f("maxInstallments", "Parcelas máximas no cartão", s.maxInstallments, "Confira as condições de parcelamento na sua conta do Mercado Pago", { inputMode: "numeric" })}
          {f("quoteThreshold", "Acima deste preço, só orçamento (R$)", (s.quoteThresholdCents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }), undefined, { inputMode: "decimal" })}
        </section>
        <section className="card grid content-start gap-4 p-5 xl:col-span-2">
          <h2 className="text-lg font-bold">Plano de manutenção</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {f("serviceRegionLabel", "Região atendida (texto do site)", s.serviceRegionLabel)}
            {f("serviceRegionUfs", "UFs atendidas", s.serviceRegionUfs.join(", "), "Siglas separadas por vírgula. Só instituições dessas UFs podem assinar")}
            {f("planGraceDays", "Carência (dias)", s.planGraceDays, "Reparos corretivos nesse período são orçados à parte. Vale para as próximas assinaturas", { inputMode: "numeric" })}
            {f("planMinMonths", "Permanência mínima no mensal (meses)", s.planMinMonths, "Vale para as próximas assinaturas", { inputMode: "numeric" })}
            {f("planTermsVersion", "Versão do termo", s.planTermsVersion, "Mude quando o texto do termo mudar: cada assinatura guarda a versão aceita")}
          </div>
          <button type="submit" className="btn btn-primary mt-2 justify-self-start">Salvar configurações</button>
        </section>
      </form>
      <section className="card mt-6 grid gap-4 p-5">
        <h2 className="text-lg font-bold">Faixas do plano</h2>
        <p className="text-sm text-muted">
          Mudar uma faixa vale só para novas assinaturas: quem já assinou mantém o valor e as condições do dia da assinatura. Para mudar uma escola de faixa, use a página da assinatura. Desmarque “Ativa” para tirar a faixa do site.
        </p>
        <ActionForm action={savePlanTiersAction} submitLabel="Salvar faixas" doneLabel="Faixas salvas.">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-2 py-2">Nome</th>
                  <th className="px-2 py-2">Equip.</th>
                  <th className="px-2 py-2">Mensal (R$)</th>
                  <th className="px-2 py-2">Anual (R$)</th>
                  <th className="px-2 py-2">Revisões/ano</th>
                  <th className="px-2 py-2">Peças (%)</th>
                  <th className="px-2 py-2">Ordem</th>
                  <th className="px-2 py-2">Ativa</th>
                </tr>
              </thead>
              <tbody>
                {[...tiers.map((t) => ({ key: t.id, p: (k: string) => `${k}_${t.id}`, t })), { key: "new", p: (k: string) => `new_${k}`, t: null }].map(({ key, p, t }) => (
                  <tr key={key} className="align-top">
                    {t && <td className="hidden"><input type="hidden" name="ids" value={t.id} /></td>}
                    <td className="px-2 py-1"><input name={p("name")} aria-label="Nome da faixa" defaultValue={t?.name ?? ""} placeholder={t ? undefined : "Nova faixa (opcional)"} className="field h-10 min-h-0" /></td>
                    <td className="px-2 py-1"><input name={p("limit")} aria-label="Limite de equipamentos" defaultValue={t?.equipmentLimit ?? ""} inputMode="numeric" className="field h-10 min-h-0 w-20" /></td>
                    <td className="px-2 py-1"><input name={p("monthly")} aria-label="Valor mensal" defaultValue={t ? (t.monthlyCents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""} inputMode="decimal" className="field h-10 min-h-0 w-28" /></td>
                    <td className="px-2 py-1"><input name={p("annual")} aria-label="Valor anual" defaultValue={t ? (t.annualCents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""} inputMode="decimal" className="field h-10 min-h-0 w-32" /></td>
                    <td className="px-2 py-1"><input name={p("revisions")} aria-label="Revisões por ano" defaultValue={t?.revisionsPerYear ?? 2} inputMode="numeric" className="field h-10 min-h-0 w-20" /></td>
                    <td className="px-2 py-1"><input name={p("discount")} aria-label="Desconto em peças (%)" defaultValue={t?.partsDiscountPercent ?? ""} inputMode="numeric" className="field h-10 min-h-0 w-20" /></td>
                    <td className="px-2 py-1"><input name={p("position")} aria-label="Ordem no site" defaultValue={t?.position ?? tiers.length + 1} inputMode="numeric" className="field h-10 min-h-0 w-20" /></td>
                    <td className="px-2 py-3"><input type="checkbox" name={p("active")} aria-label="Faixa ativa" defaultChecked={t ? t.active : true} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ActionForm>
      </section>
      <form action={sendTestEmailAction} className="card mt-6 grid max-w-xl gap-4 p-5">
        <h2 className="text-lg font-bold">Testar envio de e-mail</h2>
        <p className="text-sm text-muted">
          Envia uma mensagem de teste pelo servidor configurado ({process.env.EMAIL_PROVIDER ?? "console"}
          {process.env.SMTP_USER ? ` · ${process.env.SMTP_USER}` : ""}). Se falhar, mostra o motivo.
        </p>
        <div>
          <label className="label" htmlFor="t-to">Enviar para</label>
          <input id="t-to" name="to" type="email" defaultValue={process.env.STORE_NOTIFY_EMAIL ?? ""} className="field" />
        </div>
        <button type="submit" className="btn btn-secondary justify-self-start">Enviar e-mail de teste</button>
      </form>
      <form action={changePasswordAction} className="card mt-6 grid max-w-xl gap-4 p-5">
        <h2 className="text-lg font-bold">Trocar senha do painel</h2>
        <div>
          <label className="label" htmlFor="pw-c">Senha atual</label>
          <input id="pw-c" name="current" type="password" autoComplete="current-password" className="field" required />
        </div>
        <div>
          <label className="label" htmlFor="pw-n">Nova senha (mínimo 10 caracteres)</label>
          <input id="pw-n" name="next" type="password" autoComplete="new-password" minLength={10} className="field" required />
        </div>
        <button type="submit" className="btn btn-secondary justify-self-start">Trocar senha</button>
      </form>
    </>
  );
}
