"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/escola/ActionForm";
import type { ActionResult } from "@/lib/escola/guard";
import { parseBRLToCents } from "@/lib/money";

type Part = { description: string; full: string; discounted: string };

/** Registro de atendimento: valores digitados em reais viram centavos inteiros antes de ir ao servidor. */
export function ServiceRecordForm({ action, idPrefix }: { action: (fd: FormData) => Promise<ActionResult>; idPrefix: string }) {
  const [parts, setParts] = useState<Part[]>([]);
  const set = (i: number, k: keyof Part, v: string) => setParts((cur) => cur.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

  const send = async (fd: FormData) => {
    const out = new FormData();
    for (const k of ["type", "performedAt", "technician", "description"]) out.set(k, String(fd.get(k) ?? ""));
    out.set("laborReferenceCents", String(parseBRLToCents(String(fd.get("labor") ?? "0"))));
    out.set(
      "parts",
      JSON.stringify(parts.map((p) => ({ description: p.description, fullCents: parseBRLToCents(p.full || "0"), discountedCents: parseBRLToCents(p.discounted || "0") }))),
    );
    const r = await action(out);
    if (r.ok) setParts([]);
    return r;
  };

  return (
    <ActionForm action={send} submitLabel="Registrar atendimento" doneLabel="Atendimento registrado." resetOnSuccess>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${idPrefix}-type`}>Tipo</label>
          <select id={`${idPrefix}-type`} name="type" className="field">
            <option value="CORRECTIVE">Reparo corretivo</option>
            <option value="PREVENTIVE">Revisão preventiva</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-date`}>Data</label>
          <input id={`${idPrefix}-date`} name="performedAt" type="date" defaultValue={today} className="field" required />
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-tech`}>Técnico</label>
        <input id={`${idPrefix}-tech`} name="technician" maxLength={120} className="field" required />
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-desc`}>O que foi feito</label>
        <textarea id={`${idPrefix}-desc`} name="description" rows={3} maxLength={4000} className="field" required />
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-labor`}>Mão de obra, valor de referência (R$)</label>
        <input id={`${idPrefix}-labor`} name="labor" inputMode="decimal" defaultValue="0,00" className="field max-w-48" />
        <p className="mt-1 text-xs text-muted">Entra na economia do ano mostrada à escola (o plano cobre a mão de obra).</p>
      </div>
      <fieldset className="grid gap-2">
        <legend className="label">Peças</legend>
        {parts.map((p, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
            <input aria-label="Descrição da peça" placeholder="Peça" value={p.description} onChange={(e) => set(i, "description", e.target.value)} className="field col-span-3 h-10 min-h-0" maxLength={200} />
            <input aria-label="Valor cheio (R$)" placeholder="Cheio" inputMode="decimal" value={p.full} onChange={(e) => set(i, "full", e.target.value)} className="field h-10 min-h-0" />
            <input aria-label="Valor com desconto (R$)" placeholder="Com desconto" inputMode="decimal" value={p.discounted} onChange={(e) => set(i, "discounted", e.target.value)} className="field h-10 min-h-0" />
            <button type="button" className="p-2 text-muted hover:text-danger" aria-label="Remover peça" onClick={() => setParts((cur) => cur.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-secondary h-9 min-h-0 justify-self-start px-3 text-sm" onClick={() => setParts((cur) => [...cur, { description: "", full: "", discounted: "" }])}>
          <Plus className="size-4" aria-hidden /> Adicionar peça
        </button>
      </fieldset>
    </ActionForm>
  );
}
