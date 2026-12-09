"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { requestLoginLinkAction, type LoginLinkState } from "@/lib/escola/auth-actions";

export function LoginLinkForm() {
  const [state, action, pending] = useActionState<LoginLinkState, FormData>(requestLoginLinkAction, { status: "idle" });
  if (state.status === "sent") {
    return (
      <p role="status" className="card mt-8 p-6 text-sm">
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="card mt-8 grid gap-4 p-6">
      <div>
        <label htmlFor="email" className="label">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="email" required className="field" />
      </div>
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Site</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <button type="submit" className="btn btn-primary h-12" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Enviar link de acesso
      </button>
    </form>
  );
}
