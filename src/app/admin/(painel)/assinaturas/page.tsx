import Link from "next/link";
import { Plus } from "lucide-react";
import { AdminTitle, SubscriptionStatusBadge, Tabs } from "@/components/admin/ui";
import type { Prisma, SubscriptionStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/escola/format";
import { dbInt } from "@/lib/plano/regras";
import { BILLING_LABEL, SUBSCRIPTION_STATUS_LABEL } from "@/lib/plano/labels";
import { formatBRL } from "@/lib/money";

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; atraso?: string }> }) {
  const { status, q, atraso } = await searchParams;
  const valid = status && status in SUBSCRIPTION_STATUS_LABEL ? (status as SubscriptionStatus) : undefined;
  const digits = (q ?? "").replace(/\D/g, "");
  const filters: Prisma.SubscriptionWhereInput[] = [];
  // mesma regra do cartão "Pagamentos em atraso": PAST_DUE, ou fatura aberta vencida de plano ACTIVE/PAST_DUE/EXPIRED
  if (atraso === "1") {
    filters.push({ OR: [{ status: "PAST_DUE" }, { status: { in: ["ACTIVE", "EXPIRED"] }, invoices: { some: { status: "OPEN", dueAt: { lt: new Date() } } } }] });
  }
  if (q) {
    filters.push({
      OR: [
        { institution: { name: { contains: q, mode: "insensitive" } } },
        { institution: { legalName: { contains: q, mode: "insensitive" } } },
        ...(digits ? [{ institution: { cnpj: { contains: digits } } }] : []),
        ...(dbInt(q) ? [{ number: dbInt(q)! }] : []),
      ],
    });
  }
  const [subs, counts] = await Promise.all([
    prisma.subscription.findMany({
      where: {
        ...(valid ? { status: valid } : {}),
        AND: filters,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { institution: { select: { name: true } }, invoices: { where: { status: "OPEN" }, select: { dueAt: true } } },
    }),
    prisma.subscription.groupBy({ by: ["status"], _count: true }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const now = Date.now();
  return (
    <>
      <AdminTitle title="Assinaturas">
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <form className="w-full sm:w-64">
            <input name="q" defaultValue={q} placeholder="Buscar escola, CNPJ ou nº" className="field h-10 min-h-0" aria-label="Buscar assinaturas" />
          </form>
          <Link href="/admin/assinaturas/nova" className="btn btn-primary h-10 min-h-0">
            <Plus className="size-4" aria-hidden /> Nova assinatura faturada
          </Link>
        </div>
      </AdminTitle>
      <Tabs
        active={atraso === "1" ? "atraso" : (valid ?? "all")}
        items={[
          { key: "all", href: "/admin/assinaturas", label: "Todas" },
          { key: "atraso", href: "/admin/assinaturas?atraso=1", label: "Em atraso" },
          ...(["PAST_DUE", "ACTIVE", "PENDING", "EXPIRED", "CANCELED"] as SubscriptionStatus[]).map((s) => ({ key: s, href: `/admin/assinaturas?status=${s}`, label: SUBSCRIPTION_STATUS_LABEL[s], count: count(s) })),
        ]}
      />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3">Nº</th>
              <th className="px-4 py-3">Instituição</th>
              <th className="px-4 py-3">Faixa</th>
              <th className="px-4 py-3">Cobrança</th>
              <th className="px-4 py-3">Vigência até</th>
              <th className="px-4 py-3">Situação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {subs.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">Nenhuma assinatura.</td>
              </tr>
            )}
            {subs.map((s) => {
              const overdue = s.invoices.filter((i) => i.dueAt.getTime() < now).length;
              return (
                <tr key={s.id} className="hover:bg-surface">
                  <td className="num px-4 py-3 font-semibold">
                    <Link href={`/admin/assinaturas/${s.id}`} className="text-brand">#{s.number}</Link>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/assinaturas/${s.id}`} className="hover:text-brand">{s.institution.name}</Link>
                    {overdue > 0 && <span className="block text-xs text-danger">{overdue} fatura(s) vencida(s)</span>}
                  </td>
                  <td className="px-4 py-3">{s.tierName} <span className="num text-xs text-muted">{formatBRL(s.priceCents)}</span></td>
                  <td className="px-4 py-3">{BILLING_LABEL[s.billing]}</td>
                  <td className="px-4 py-3 text-muted">{s.currentPeriodEnd ? fmtDate(s.currentPeriodEnd) : "—"}</td>
                  <td className="px-4 py-3"><SubscriptionStatusBadge status={s.status} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
