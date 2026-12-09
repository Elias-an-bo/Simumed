"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/escola/guard";

/** Campos de foto avisam o formulário enquanto reduzem as imagens, para o envio não levar os originais. */
export const PhotosBusyContext = createContext<(busy: boolean) => void>(() => {});
export const usePhotosBusy = () => useContext(PhotosBusyContext);

/** Formulário que chama uma ação do servidor e mostra o erro devolvido. */
export function ActionForm({
  action,
  submitLabel,
  resetOnSuccess,
  disabled,
  doneLabel = "Salvo.",
  successHref,
  children,
}: {
  /** Pode devolver `id` (criação); com `successHref`, vai para `${successHref}${id}`. */
  action: (fd: FormData) => Promise<ActionResult | { ok: true; id: string }>;
  successHref?: string;
  submitLabel: string;
  resetOnSuccess?: boolean;
  disabled?: boolean;
  doneLabel?: string;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const [busyPhotos, setBusyPhotos] = useState(false);
  const router = useRouter();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        start(async () => {
          try {
            const r = await action(fd);
            setError(r.ok ? null : r.error);
            setDone(r.ok);
            if (r.ok && resetOnSuccess) form.reset();
            if (r.ok && successHref && "id" in r) router.push(`${successHref}${r.id}`);
          } catch (e) {
            // redirect()/notFound() da ação são navegação, não falha de envio
            unstable_rethrow(e);
            setDone(false);
            setError("Não foi possível enviar. Se há fotos, confira se não são grandes demais e tente de novo.");
          }
        });
      }}
      className="grid gap-4"
    >
      <PhotosBusyContext.Provider value={setBusyPhotos}>{children}</PhotosBusyContext.Provider>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {done && !error && <p role="status" className="text-sm text-success">{doneLabel}</p>}
      <div>
        <button type="submit" className="btn btn-primary h-11 px-5" disabled={pending || disabled || busyPhotos}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} {submitLabel}
        </button>
      </div>
    </form>
  );
}
