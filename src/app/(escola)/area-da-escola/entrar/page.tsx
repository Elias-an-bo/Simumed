import type { Metadata } from "next";
import { LoginLinkForm } from "./LoginLinkForm";

export const metadata: Metadata = { title: "Área da escola — entrar", robots: { index: false } };

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  return (
    <div className="mx-auto w-full max-w-sm">
      <h1 className="text-center text-2xl font-bold">Área da escola</h1>
      <p className="mt-2 text-center text-sm text-muted">Informe seu e-mail e enviaremos um link de acesso, sem senha.</p>
      {erro === "link" && (
        <p role="alert" className="mt-6 rounded-[var(--radius-control)] bg-[#fdecec] p-3 text-sm text-danger">
          Link vencido ou já usado. Peça outro.
        </p>
      )}
      <LoginLinkForm />
    </div>
  );
}
