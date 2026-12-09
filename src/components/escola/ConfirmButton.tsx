"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/escola/guard";

/** Botão de ação do servidor com confirmação (arquivar, remover). */
export function ConfirmButton({
  action,
  label,
  confirm,
  redirectTo,
  disabled,
}: {
  action: () => Promise<ActionResult>;
  label: string;
  confirm: string;
  redirectTo?: string;
  disabled?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className="btn btn-secondary h-9 px-3 text-sm"
        disabled={pending || disabled}
        onClick={() => {
          if (!window.confirm(confirm)) return;
          start(async () => {
            const r = await action();
            if (!r.ok) setError(r.error);
            else if (redirectTo) router.push(redirectTo);
          });
        }}
      >
        {label}
      </button>
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </span>
  );
}
