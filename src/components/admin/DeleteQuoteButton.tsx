"use client";

import { useTransition } from "react";

export function DeleteQuoteButton({ action }: { action: () => Promise<void> }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-ghost text-red-700"
      disabled={pending}
      onClick={() => {
        if (confirm("Apagar definitivamente esta solicitação e os dados pessoais dela?")) start(() => action());
      }}
    >
      {pending ? "Apagando…" : "Apagar solicitação e dados"}
    </button>
  );
}
