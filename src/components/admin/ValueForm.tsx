"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/escola/guard";

/**
 * Uma escolha (lista ou data) mais um botão, para ações do painel que recebem um valor:
 * baixar fatura (forma de pagamento), trocar faixa, mudar situação, agendar, cancelar com motivo.
 */
export function ValueForm<T extends string>({
  action,
  label,
  submit,
  options,
  type = "select",
  placeholder,
  confirm,
  danger,
}: {
  action: (value: T) => Promise<ActionResult>;
  label: string;
  submit: string;
  options?: { value: T; label: string }[];
  type?: "select" | "date" | "text";
  placeholder?: string;
  confirm?: string;
  danger?: boolean;
}) {
  const [value, setValue] = useState<string>(options?.[0]?.value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const id = `vf-${label.replace(/\W+/g, "-")}`;
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await action(value as T);
          setError(r.ok ? null : r.error);
          setDone(r.ok);
        });
      }}
    >
      <label className="label" htmlFor={id}>{label}</label>
      <div className="flex flex-wrap gap-2">
        {type === "select" ? (
          <select id={id} className="field h-10 min-h-0 flex-1" value={value} onChange={(e) => setValue(e.target.value)}>
            {options?.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        ) : (
          <input id={id} type={type} className="field h-10 min-h-0 flex-1" value={value} placeholder={placeholder} onChange={(e) => setValue(e.target.value)} required />
        )}
        <button type="submit" className={`btn h-10 min-h-0 px-4 ${danger ? "btn-secondary text-danger" : "btn-secondary"}`} disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} {submit}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {done && !error && <p role="status" className="text-sm text-success">Feito.</p>}
    </form>
  );
}
