"use client";

import { useState } from "react";
import { unstable_rethrow } from "next/navigation";
import { CardForm } from "@/components/checkout/CardForm";
import { updateCardAction } from "@/lib/escola/pagamentos-actions";

/** Troca do cartão da assinatura mensal. O token vai direto para a ação do servidor e nunca é guardado aqui. */
export function CardChange({
  provider,
  publicKey,
  amountCents,
  email,
}: {
  provider: string;
  publicKey: string | null;
  amountCents: number;
  email: string;
}) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <CardForm
        provider={provider}
        publicKey={publicKey}
        amountCents={amountCents}
        maxInstallments={1}
        email={email}
        disabled={busy}
        submitLabel="Salvar cartão"
        onSubmit={async (card) => {
          setBusy(true);
          setMsg(null);
          try {
            const r = await updateCardAction(card.token);
            setMsg(r.ok ? { ok: true, text: "Cartão atualizado. As próximas cobranças usarão o novo cartão." } : { ok: false, text: r.error });
          } catch (e) {
            unstable_rethrow(e);
            setMsg({ ok: false, text: "Não conseguimos atualizar o cartão. Confira os dados ou use outro cartão." });
          } finally {
            setBusy(false);
          }
        }}
      />
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`mt-3 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
