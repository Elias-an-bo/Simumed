import type { Metadata } from "next";
import { ActionForm } from "@/components/escola/ActionForm";
import { ConfirmButton } from "@/components/escola/ConfirmButton";
import { PlanBanner } from "@/components/escola/PlanBanner";
import { inviteMemberAction, removeMemberAction } from "@/lib/escola/actions";
import { fmtDate } from "@/lib/escola/format";
import { writeBlock } from "@/lib/escola/guard";
import { getCurrentSubscription, listTeam } from "@/lib/escola/queries";
import { requireSchool } from "@/lib/escola/session";

export const metadata: Metadata = { title: "Equipe — área da escola", robots: { index: false } };

export default async function EquipePage() {
  const { institution, user } = await requireSchool();
  const [sub, team] = await Promise.all([getCurrentSubscription(institution.id), listTeam(institution.id)]);
  const owner = user.role === "OWNER";
  const blocked = writeBlock(sub) != null;
  const members = team.filter((m) => m.removedAt == null);
  return (
    <>
      <h1 className="text-2xl font-bold sm:text-[28px]">Equipe</h1>
      <p className="mt-1 text-muted">Quem pode entrar na área da escola e abrir chamados.</p>
      <div className="mt-6">
        <PlanBanner subscription={sub} />
      </div>
      <ul className="grid gap-3">
        {members.map((m) => (
          <li key={m.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-semibold text-ink">{m.name}</p>
              <p className="text-sm text-muted">
                {m.email} · {m.role === "OWNER" ? "Responsável" : "Membro"}
                {m.lastLoginAt ? ` · último acesso ${fmtDate(m.lastLoginAt)}` : " · ainda não entrou"}
              </p>
            </div>
            {owner && m.role === "MEMBER" && m.id !== user.id && (
              <ConfirmButton
                action={removeMemberAction.bind(null, m.id)}
                label="Remover"
                confirm={`Remover ${m.name} da equipe? O acesso é encerrado agora.`}
                disabled={blocked}
              />
            )}
          </li>
        ))}
      </ul>

      {owner && !blocked && (
        <section className="card mt-8 p-6">
          <h2 className="text-lg font-bold">Convidar pessoa</h2>
          <p className="mt-1 text-sm text-muted">Enviamos um link de acesso por e-mail. O link vale por 15 minutos.</p>
          <div className="mt-4">
            <ActionForm action={inviteMemberAction} submitLabel="Enviar convite" resetOnSuccess>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="inv-name" className="label">Nome completo</label>
                  <input id="inv-name" name="name" required minLength={5} maxLength={120} className="field" />
                </div>
                <div>
                  <label htmlFor="inv-email" className="label">E-mail</label>
                  <input id="inv-email" name="email" type="email" required maxLength={200} className="field" />
                </div>
              </div>
            </ActionForm>
          </div>
        </section>
      )}
    </>
  );
}
