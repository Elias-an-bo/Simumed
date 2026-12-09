import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { CopyButton } from "@/components/checkout/OrderLive";
import { FakeInvoicePayButton, InvoicePay, PlanPoller } from "@/components/plano/InvoicePay";
import { prisma } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { getSubscriptionWithToken } from "@/lib/plano/actions";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Sua assinatura", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ReadyPage({ searchParams }: { searchParams: Promise<{ a?: string; t?: string }> }) {
  const { a, t } = await searchParams;
  const sub = await getSubscriptionWithToken(a, t);
  if (!sub) notFound();
  const [settings, owner, invoice] = await Promise.all([
    getSettings(),
    sub.termsAcceptedById ? prisma.clientUser.findUnique({ where: { id: sub.termsAcceptedById }, select: { email: true } }) : null,
    prisma.invoice.findFirst({ where: { subscriptionId: sub.id, status: { in: ["OPEN", "PAID"] } }, orderBy: { createdAt: "desc" } }),
  ]);
  const provider = process.env.PAYMENT_PROVIDER === "mercadopago" ? "mercadopago" : "fake";
  const live = sub.status === "ACTIVE" || sub.status === "PAST_DUE";
  const annualOpen = sub.status === "PENDING" && sub.billing !== "MONTHLY_CARD" && invoice?.status === "OPEN";
  const waiting =
    (sub.status === "PENDING" && sub.billing === "MONTHLY_CARD" && !!sub.mpPreapprovalId) ||
    (sub.status === "PENDING" && invoice?.status === "PAID") ||
    (annualOpen && !!invoice && (invoice.paymentStatus === "pending" || invoice.paymentStatus === "in_process" || invoice.paymentStatus === "authorized"));
  const retryInvoice = annualOpen && !waiting;

  return (
    <div className="container-site max-w-3xl py-8 md:py-12">
      <PlanPoller active={sub.status === "PENDING" && (waiting || annualOpen)} />
      <p className="text-sm text-muted">Assinatura nº {sub.number}</p>
      <h1 className="mt-1 text-[28px] font-bold sm:text-[34px]">
        {live ? "Assinatura ativa" : sub.status === "PENDING" ? (waiting ? "Aguardando a confirmação" : "Falta concluir o pagamento") : "Assinatura encerrada"}
      </h1>

      {live && (
        <section className="card mt-6 flex items-start gap-3 p-6">
          <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success" aria-hidden />
          <div className="text-[15px]">
            <p className="font-semibold text-ink">Plano {sub.tierName} ativado.</p>
            <p className="mt-1 text-muted">
              Enviamos para {owner?.email ?? "o e-mail do responsável"} o link de acesso à área da escola, válido por 15 minutos. Se ele expirar, peça outro na tela de entrada.
            </p>
            <Link href="/area-da-escola/entrar" className="btn btn-primary mt-4">
              Ir para a área da escola
            </Link>
          </div>
        </section>
      )}

      {sub.status === "PENDING" && sub.billing === "MONTHLY_CARD" && !sub.mpPreapprovalId && (
        <section className="card mt-6 border-warn/40 p-6">
          <p className="flex items-start gap-3 text-[15px]">
            <XCircle className="mt-0.5 size-6 shrink-0 text-danger" aria-hidden />
            O pagamento não foi concluído e nada foi cobrado.
          </p>
          <Link href="/plano-de-manutencao/assinar" className="btn btn-primary mt-4">
            Tentar de novo
          </Link>
        </section>
      )}

      {sub.status === "PENDING" && waiting && !(invoice?.method === "PIX" || invoice?.method === "BOLETO") && (
        <section className="card mt-6 flex items-start gap-3 p-6">
          <Clock className="mt-0.5 size-6 shrink-0 text-warn" aria-hidden />
          <p className="text-[15px]">
            Estamos aguardando a confirmação do seu banco. Esta página atualiza sozinha e avisaremos por e-mail assim que o plano for ativado.
          </p>
        </section>
      )}

      {annualOpen && invoice && waiting && invoice.method === "PIX" && invoice.pixQrCode && (
        <section className="card mt-6 grid gap-6 p-6 sm:grid-cols-[220px_1fr]">
          {invoice.pixQrCodeBase64 && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${invoice.pixQrCodeBase64}`} alt="QR Code do Pix" className="mx-auto size-[220px] rounded-xl border border-line bg-white p-2" />
          )}
          <div>
            <h2 className="text-xl font-bold">Pague com Pix</h2>
            <p className="mt-2 text-[15px] text-muted">
              Abra o app do seu banco, escolha Pix e leia o QR Code ou use o código copia e cola. Valor: <strong className="text-ink">{formatBRL(invoice.amountCents)}</strong>.
            </p>
            {invoice.pixExpiresAt && (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-warn">
                <Clock className="size-4" aria-hidden /> Válido até {invoice.pixExpiresAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
              </p>
            )}
            <label htmlFor="pix-code" className="label mt-4">Pix copia e cola</label>
            <textarea id="pix-code" readOnly rows={3} className="field font-mono text-xs" value={invoice.pixQrCode} />
            <div className="mt-3">
              <CopyButton text={invoice.pixQrCode} />
            </div>
            <p className="mt-3 text-sm text-muted">Esta página atualiza sozinha quando o pagamento for confirmado.</p>
            {provider === "fake" && <FakeInvoicePayButton invoiceId={invoice.id} token={sub.accessToken} />}
          </div>
        </section>
      )}

      {annualOpen && invoice && waiting && invoice.method === "BOLETO" && invoice.boletoUrl && (
        <section className="card mt-6 p-6">
          <h2 className="text-xl font-bold">Pague o boleto</h2>
          <p className="mt-2 text-[15px] text-muted">
            Valor: <strong className="text-ink">{formatBRL(invoice.amountCents)}</strong>. Após o pagamento, a compensação leva até 3 dias úteis; o plano é ativado quando for confirmada.
          </p>
          <a href={invoice.boletoUrl} target="_blank" rel="noopener" className="btn btn-primary mt-4">
            Abrir boleto
          </a>
          {provider === "fake" && <FakeInvoicePayButton invoiceId={invoice.id} token={sub.accessToken} />}
        </section>
      )}

      {retryInvoice && invoice && (
        <section className="card mt-6 p-6">
          <h2 className="text-xl font-bold">{invoice.paymentStatus === "rejected" ? "Pagamento não aprovado" : "Escolha como pagar"}</h2>
          <div className="mt-4">
            <InvoicePay
              invoiceId={invoice.id}
              accessToken={sub.accessToken}
              amountCents={invoice.amountCents}
              provider={provider}
              publicKey={process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? null}
              maxInstallments={settings.maxInstallments}
              email={owner?.email ?? ""}
            />
          </div>
        </section>
      )}

      {sub.status === "EXPIRED" && (
        <section className="card mt-6 p-6 text-[15px]">
          <p>Este plano venceu. Fale com a Simumed para renovar.</p>
          <Link href="/contato" className="btn btn-primary mt-4">
            Falar com a Simumed
          </Link>
        </section>
      )}

      {sub.status === "CANCELED" && (
        <section className="card mt-6 p-6 text-[15px]">
          <p>Esta assinatura foi cancelada ou substituída por um novo cadastro. Para assinar, comece de novo.</p>
          <Link href="/plano-de-manutencao" className="btn btn-primary mt-4">
            Ver o plano
          </Link>
        </section>
      )}
    </div>
  );
}
