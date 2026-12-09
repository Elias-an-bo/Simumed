import type { Metadata } from "next";
import { confirmLoginAction } from "@/lib/escola/auth-actions";

export const metadata: Metadata = { title: "Área da escola — confirmar acesso", robots: { index: false }, referrer: "no-referrer" };

// Este GET não toca no token: leitores de e-mail costumam pré-carregar links. Só o POST consome.
export default async function ConfirmarPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  return (
    <div className="mx-auto w-full max-w-sm text-center">
      <h1 className="text-2xl font-bold">Entrar na área da escola</h1>
      <form action={confirmLoginAction} className="card mt-8 grid gap-4 p-6">
        <input type="hidden" name="t" value={t ?? ""} />
        <button type="submit" className="btn btn-primary h-12">Entrar na área da escola</button>
      </form>
    </div>
  );
}
