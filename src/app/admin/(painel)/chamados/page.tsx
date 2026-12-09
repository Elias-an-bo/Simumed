import Link from "next/link";
import { AdminTitle, Tabs, TicketStatusBadge } from "@/components/admin/ui";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/escola/format";
import { dbInt } from "@/lib/plano/regras";
import { TICKET_TYPE_LABEL } from "@/lib/plano/labels";
import { ticketsWithoutResponse } from "@/lib/plano/pendencias";

const FINAL = ["DONE", "CANCELED"] as const;
const FILTERS = { abertos: "Abertos", "sem-resposta": "Sem resposta", encerrados: "Encerrados", todos: "Todos" } as const;
type Filter = keyof typeof FILTERS;

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; q?: string }> }) {
  const { filtro, q } = await searchParams;
  const filter: Filter = filtro && filtro in FILTERS ? (filtro as Filter) : "abertos";
  const late = await ticketsWithoutResponse(new Date());
  const lateIds = new Set(late.map((t) => t.id));
  const [tickets, open, closed] = await Promise.all([
    prisma.ticket.findMany({
      where: {
        ...(filter === "abertos" ? { status: { notIn: [...FINAL] } } : filter === "encerrados" ? { status: { in: [...FINAL] } } : filter === "sem-resposta" ? { id: { in: [...lateIds] } } : {}),
        ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { institution: { name: { contains: q, mode: "insensitive" } } }, ...(dbInt(q) ? [{ number: dbInt(q)! }] : [])] } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { institution: { select: { name: true } }, equipment: { select: { name: true } } },
    }),
    prisma.ticket.count({ where: { status: { notIn: [...FINAL] } } }),
    prisma.ticket.count({ where: { status: { in: [...FINAL] } } }),
  ]);
  return (
    <>
      <AdminTitle title="Chamados">
        <form className="w-full sm:w-72">
          {filtro && <input type="hidden" name="filtro" value={filter} />}
          <input name="q" defaultValue={q} placeholder="Buscar nº, título ou escola" className="field h-10 min-h-0" aria-label="Buscar chamados" />
        </form>
      </AdminTitle>
      <Tabs
        active={filter}
        items={(Object.keys(FILTERS) as Filter[]).map((k) => ({
          key: k,
          href: `/admin/chamados?filtro=${k}`,
          label: FILTERS[k],
          count: k === "abertos" ? open : k === "sem-resposta" ? late.length : k === "encerrados" ? closed : undefined,
        }))}
      />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3">Nº</th>
              <th className="px-4 py-3">Aberto em</th>
              <th className="px-4 py-3">Escola</th>
              <th className="px-4 py-3">Chamado</th>
              <th className="px-4 py-3">Situação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {tickets.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">Nenhum chamado.</td>
              </tr>
            )}
            {tickets.map((t) => (
              <tr key={t.id} className="hover:bg-surface">
                <td className="num px-4 py-3 font-semibold">
                  <Link href={`/admin/chamados/${t.number}`} className="text-brand">#{t.number}</Link>
                </td>
                <td className="px-4 py-3 text-muted">{fmtDate(t.createdAt)}</td>
                <td className="px-4 py-3">{t.institution.name}</td>
                <td className="px-4 py-3">
                  <Link href={`/admin/chamados/${t.number}`} className="hover:text-brand">{t.title}</Link>
                  <span className="block text-xs text-muted">
                    {TICKET_TYPE_LABEL[t.type]}{t.equipment ? ` · ${t.equipment.name}` : ""}{t.inGracePeriod ? " · em carência" : ""}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <TicketStatusBadge status={t.status} />
                  {lateIds.has(t.id) && <span className="ml-2 text-xs font-semibold text-danger">sem resposta</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
