import Link from "next/link";
import { prisma } from "@/lib/db";
import { writeBlock } from "@/lib/escola/guard";

/** Aviso de plano sem escrita (vencido, cancelado ou ainda não ativo). Plano vencido com fatura de renovação aberta aponta para Pagamentos. */
export async function PlanBanner({ subscription }: { subscription: { id?: string; status: string } | null }) {
  const msg = writeBlock(subscription);
  if (!msg) return null;
  const renewal =
    subscription?.status === "EXPIRED" && subscription.id
      ? (await prisma.invoice.count({ where: { subscriptionId: subscription.id, status: "OPEN" } })) > 0
      : false;
  return (
    <p role="status" className="mb-6 rounded-[var(--radius-control)] border border-line bg-warn-soft px-4 py-3 text-sm text-warn">
      {msg}
      {renewal && (
        <>
          {" "}
          Para renovar, pague a fatura em{" "}
          <Link href="/area-da-escola/pagamentos" className="font-semibold underline">
            Pagamentos
          </Link>
          .
        </>
      )}
    </p>
  );
}
