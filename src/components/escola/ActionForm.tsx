"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/escola/guard";

/** Formulário que chama uma ação do servidor e mostra o erro devolvido. */
export function ActionForm({
  action,
  submitLabel,
  resetOnSuccess,
  disabled,
  children,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  submitLabel: string;
  resetOnSuccess?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        start(async () => {
          const r = await action(fd);
          setError(r.ok ? null : r.error);
          setDone(r.ok);
          if (r.ok && resetOnSuccess) form.reset();
        });
      }}
      className="grid gap-4"
    >
      {children}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {done && !error && <p role="status" className="text-sm text-success">Salvo.</p>}
      <div>
        <button type="submit" className="btn btn-primary h-11 px-5" disabled={pending || disabled}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} {submitLabel}
        </button>
      </div>
    </form>
  );
}
