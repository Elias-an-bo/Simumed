import Link from "next/link";
import { logoutSchoolAction } from "@/lib/escola/actions";

const LINKS = [
  { href: "/area-da-escola", label: "Início" },
  { href: "/area-da-escola/equipamentos", label: "Equipamentos" },
  { href: "/area-da-escola/chamados", label: "Chamados" },
  { href: "/area-da-escola/pagamentos", label: "Pagamentos" },
  { href: "/area-da-escola/equipe", label: "Equipe" },
];

export function SchoolNav({ institutionName, userName }: { institutionName: string; userName: string }) {
  return (
    <div className="flex flex-1 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
      <nav aria-label="Área da escola" className="flex items-center gap-1 text-sm font-semibold">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="rounded-[var(--radius-control)] px-3 py-2 text-ink hover:bg-surface hover:text-brand">
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-3 text-sm">
        <span className="hidden text-muted sm:inline">{institutionName} · {userName}</span>
        <form action={logoutSchoolAction}>
          <button type="submit" className="btn btn-ghost h-9 px-3 text-sm">Sair</button>
        </form>
      </div>
    </div>
  );
}
