import type { Metadata } from "next";
import { CardChange } from "@/components/escola/CardChange";
import { ConfirmButton } from "@/components/escola/ConfirmButton";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { InvoicePay } from "@/components/plano/InvoicePay";
import { fmtDate } from "@/lib/escola/format";
import { cancelSubscriptionAction } from "@/lib/escola/pagamentos-actions";
import { listInvoices } from "@/lib/escola/pagamentos";
import { getCurrentSubscription } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";
import { formatBRL } from "@/lib/money";
import { BILLING_LABEL, INVOICE_STATUS_LABEL, SUBSCRIPTION_STATUS_LABEL } from "@/lib/plano/labels";
import { canCancel } from "@/lib/plano/regras";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Pagamentos — área da escola", robots: { index: false } };

const METHOD_LABEL = { PIX: "Pix", CARD: "cartão", BOLETO: "boleto" } as const;

export default async function PagamentosPage() {
  const { institution, user } = await requireSchool();
  const now = new Date();
  const [sub, invoices, settings] = await Promise.all([getCurrentSubscription(institution.id), listInvoices(institution.id), getSettings()]);
  const owner = user.role === "OWNER";
  const live = sub?.status === "ACTIVE" || sub?.status === "PAST_DUE";
  const provider = process.env.PAYMENT_PROVIDER === "mercadopago" ? "mercadopago" : "fake";
  const publicKey = process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? null;
  const cancel = sub ? canCancel(sub, "OWNER", now) : null;
  const canChangeCard = !!sub && live && sub.billing === "MONTHLY_CARD" && !!sub.mpPreapprovalId;

  return (
    <>
      <h1 className="text-2xl font-bold sm:text-[28px]">Pagamentos</h1>
      <p className="mt-1 text-muted">Situação do plano, faturas e recibos.</p>
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>

      {sub && (
        <section className="card p-6">
          <h2 className="text-lg font-bold">Situação do plano</h2>
          <p className="mt-2 text-[15px]">
            {sub.tierName} · {BILLING_LABEL[sub.billing]} · <strong>{SUBSCRIPTION_STATUS_LABEL[sub.status]}</strong>
          </p>
          <p className="num mt-1 text-sm text-muted">
            {formatBRL(sub.priceCents)}
            {sub.billing === "MONTHLY_CARD" ? " por mês" : " por ano"}
            {sub.currentPeriodEnd && ` · período até ${fmtDate(sub.currentPeriodEnd)}`}
          </p>
          {sub.status === "PAST_DUE" && sub.billing === "MONTHLY_CARD" && (
            <p className="mt-2 text-sm text-warn">A última cobrança não foi aprovada. Atualize o cartão abaixo para manter o plano em dia.</p>
          )}
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-bold">Faturas</h2>
        {invoices.length === 0 ? (
          <p className="card mt-3 p-6 text-muted">Nenhuma fatura até agora.</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {invoices.map((inv) => (
              <li key={inv.id} className="card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-ink">Fatura nº {inv.number}</p>
                    <p className="text-sm text-muted">
                      Período {fmtDate(inv.periodStart)} a {fmtDate(inv.periodEnd)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="num font-semibold text-ink">{formatBRL(inv.amountCents)}</p>
                    <p className="text-sm text-muted">{INVOICE_STATUS_LABEL[inv.status]}</p>
                  </div>
                </div>
                {inv.status === "PAID" && inv.paidAt && (
                  <p className="mt-2 text-sm text-muted">
                    Recibo: paga em {fmtDate(inv.paidAt)}
                    {inv.method ? ` por ${METHOD_LABEL[inv.method]}` : ""}.
                  </p>
                )}
                {inv.status === "OPEN" && (
                  <div className="mt-4 border-t border-line pt-4">
                    {inv.boletoUrl && (
                      <p className="mb-3 text-sm">
                        Boleto já gerado:{" "}
                        <a href={inv.boletoUrl} className="font-semibold text-brand underline" target="_blank" rel="noopener noreferrer">
                          abrir boleto
                        </a>
                        .
                      </p>
                    )}
                    {inv.pixQrCode && inv.pixExpiresAt && inv.pixExpiresAt.getTime() > now.getTime() && (
                      <div className="mb-3 text-sm">
                        <p>Pix copia e cola (vale até {fmtDate(inv.pixExpiresAt)}):</p>
                        <p className="mt-1 break-all rounded-[var(--radius-control)] bg-surface p-2 font-mono text-xs">{inv.pixQrCode}</p>
                      </div>
                    )}
                    <InvoicePay
                      invoiceId={inv.id}
                      amountCents={inv.amountCents}
                      provider={provider}
                      publicKey={publicKey}
                      maxInstallments={settings.maxInstallments}
                      email={user.email}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {sub && live && !owner && (
        <p className="card mt-8 p-5 text-sm text-muted">Só o responsável da instituição pode trocar o cartão ou cancelar o plano.</p>
      )}

      {owner && canChangeCard && sub && (
        <section className="card mt-8 p-6">
          <h2 className="text-lg font-bold">Cartão da mensalidade</h2>
          <p className="mt-1 text-sm text-muted">Informe o novo cartão. As próximas cobranças de {formatBRL(sub.priceCents)} usarão ele.</p>
          <div className="mt-4">
            <CardChange provider={provider} publicKey={publicKey} amountCents={sub.priceCents} email={user.email} />
          </div>
        </section>
      )}

      {owner && sub && live && cancel && (
        <section className="card mt-8 p-6">
          <h2 className="text-lg font-bold">Cancelar o plano</h2>
          {cancel.ok ? (
            <>
              <p className="mt-1 text-sm text-muted">O cancelamento encerra as cobranças e o acesso ao plano. Não dá para desfazer.</p>
              <div className="mt-4">
                <ConfirmButton
                  action={cancelSubscriptionAction}
                  label="Cancelar o plano"
                  confirm="Cancelar o Plano de Manutenção? As cobranças são encerradas agora."
                  redirectTo="/area-da-escola"
                />
              </div>
            </>
          ) : sub.billing === "MONTHLY_CARD" && sub.minTermEndsAt ? (
            <p className="mt-1 text-sm text-muted">Cancelamento disponível a partir de {fmtDate(sub.minTermEndsAt)}.</p>
          ) : (
            <p className="mt-1 text-sm text-muted">{cancel.reason}</p>
          )}
        </section>
      )}
    </>
  );
}
