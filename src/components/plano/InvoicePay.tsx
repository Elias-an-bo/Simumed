"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CreditCard, Loader2, QrCode } from "lucide-react";
import { CardForm, type CardResult } from "@/components/checkout/CardForm";
import { formatBRL } from "@/lib/money";

type Method = "PIX" | "CARD" | "BOLETO";

/** Pagamento de uma fatura (anual): Pix, boleto ou cartão. O valor é só exibição; quem cobra é o servidor. */
export function InvoicePay({
  invoiceId,
  accessToken,
  amountCents,
  provider,
  publicKey,
  maxInstallments,
  email,
  onDone,
}: {
  invoiceId: string;
  /** Token da assinatura (cadastro pelo site). Sem ele, vale a sessão da área da escola. */
  accessToken?: string;
  amountCents: number;
  provider: string;
  publicKey: string | null;
  maxInstallments: number;
  email: string;
  /** Chamado quando a cobrança foi criada (Pix/boleto gerado ou cartão aceito). Padrão: atualizar a página. */
  onDone?: () => void;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<Method | null>(null);
  const [busy, setBusy] = useState<Method | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function pay(m: Method, card?: CardResult) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(m);
    setError(null);
    try {
      const r = await fetch("/api/plano/fatura", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ invoiceId, accessToken, method: m, card }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; message?: string | null };
      if (!r.ok) setError(d.error ?? "Não foi possível gerar o pagamento.");
      else if (d.message) setError(d.message);
      else if (onDone) onDone();
      else router.refresh();
    } catch {
      setError("Sem conexão. Verifique a internet e tente de novo.");
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  const choices: { m: Method; label: string; icon: typeof QrCode }[] = [
    { m: "PIX", label: "Pix", icon: QrCode },
    { m: "BOLETO", label: "Boleto", icon: Banknote },
    { m: "CARD", label: "Cartão de crédito", icon: CreditCard },
  ];

  return (
    <div>
      <p className="text-[15px] text-muted">
        Valor a pagar: <strong className="num text-ink">{formatBRL(amountCents)}</strong>. Escolha como prefere pagar.
      </p>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Forma de pagamento">
        {choices.map(({ m, label, icon: Icon }) => (
          <button
            key={m}
            type="button"
            className={`btn ${method === m ? "btn-primary" : "btn-secondary"}`}
            aria-pressed={method === m}
            disabled={busy !== null}
            onClick={() => {
              setMethod(m);
              setError(null);
              if (m !== "CARD") void pay(m);
            }}
          >
            {busy === m ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Icon className="size-4" aria-hidden />} {label}
          </button>
        ))}
      </div>
      {method === "CARD" && (
        <div className="mt-4">
          <CardForm
            provider={provider}
            publicKey={publicKey}
            amountCents={amountCents}
            maxInstallments={maxInstallments}
            email={email}
            disabled={busy !== null}
            onSubmit={(card) => pay("CARD", card)}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Atualiza a página enquanto a assinatura espera a confirmação (Pix, boleto ou banco). Para depois de uns 10 minutos. */
export function PlanPoller({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    let n = 0;
    const t = setInterval(() => {
      if (++n > 120) return clearInterval(t);
      router.refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [active, router]);
  return null;
}

/** Só no ambiente de teste (PAYMENT_PROVIDER=fake): aprova o Pix/boleto da fatura. */
export function FakeInvoicePayButton({ invoiceId, token }: { invoiceId: string; token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn mt-3 w-full border border-dashed border-warn/60 text-sm text-warn"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/dev/fake-pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ invoiceId, t: token }) });
        router.refresh();
        setBusy(false);
      }}
    >
      Simular pagamento aprovado (ambiente de teste)
    </button>
  );
}
