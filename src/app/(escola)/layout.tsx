import { Logo } from "@/components/Logo";
import { SchoolNav } from "@/components/escola/SchoolNav";
import { getSchoolSession } from "@/lib/escola/session";

export default async function EscolaLayout({ children }: { children: React.ReactNode }) {
  const session = await getSchoolSession();
  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex min-h-16 max-w-5xl flex-wrap items-center gap-x-6 px-4">
          <Logo />
          {session && <SchoolNav institutionName={session.institution.name} userName={session.user.name} />}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10">{children}</main>
    </div>
  );
}
