import { writeBlock } from "@/lib/escola/guard";

/** Aviso de plano sem escrita (vencido, cancelado ou ainda não ativo). */
export function PlanBanner({ subscription }: { subscription: { status: string } | null }) {
  const msg = writeBlock(subscription);
  if (!msg) return null;
  return (
    <p role="status" className="mb-6 rounded-[var(--radius-control)] border border-line bg-warn-soft px-4 py-3 text-sm text-warn">
      {msg}
    </p>
  );
}
