import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";

const sent = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/plano/emails", () => ({ sendLoginLink: (...a: unknown[]) => sent(...a) }));

// sessão simulada: a instituição A, dona
const current: { value: { user: { id: string; name: string; email: string; role: "OWNER" | "MEMBER" }; institution: { id: string; name: string } } | null } = { value: null };
vi.mock("@/lib/escola/session", () => ({
  requireSchool: async () => {
    if (!current.value) throw new Error("sem sessão");
    return current.value;
  },
  requireSchoolOwner: async () => current.value,
  destroySchoolSession: async () => {},
}));

import {
  addEquipmentAction,
  archiveEquipmentAction,
  inviteMemberAction,
  removeMemberAction,
  updateEquipmentAction,
} from "@/lib/escola/actions";
import { getEquipment, getOverview, listEquipment } from "@/lib/escola/queries";

const rnd = () => Math.random().toString(36).slice(2);
const cnpj = () => Array.from({ length: 14 }, () => randomInt(10)).join("");
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};

let tierId: string;
const created: string[] = [];
const ids: { a: string; b: string; ownerA: string; ownerB: string; memberB: string; memberA: string; eqB: string } = {} as never;
let emailOwnerA: string;

async function makeInstitution(limit: number, status: "ACTIVE" | "EXPIRED" | "PENDING" = "ACTIVE") {
  const inst = await prisma.institution.create({
    data: { name: `Escola ${rnd()}`, legalName: "X LTDA", cnpj: cnpj(), cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  created.push(inst.id);
  await prisma.subscription.create({
    data: {
      accessToken: rnd() + Date.now(), institutionId: inst.id, tierId, tierName: "T", priceCents: 1000, equipmentLimit: limit,
      revisionsPerYear: 2, partsDiscountPercent: 5, billing: "MONTHLY_CARD", status, graceDays: 30, minMonths: 6,
      startedAt: status === "PENDING" ? null : new Date(Date.now() - 100 * 86_400_000), termsVersion: "v1", termsAcceptedAt: new Date(),
    },
  });
  return inst.id;
}
const sessionOf = (instId: string, userId: string, role: "OWNER" | "MEMBER" = "OWNER") => ({
  user: { id: userId, name: "N", email: "n@x.com", role },
  institution: { id: instId, name: "I" },
});
const eqData = (institutionId: string, name = "Simulador") => ({ institutionId, type: "SIMULATOR" as const, name, coveredSince: new Date() });

beforeAll(async () => {
  tierId = (await prisma.planTier.create({ data: { slug: `t-${rnd()}`, name: "T", equipmentLimit: 5, monthlyCents: 1000, annualCents: 10000, partsDiscountPercent: 5, position: 99 } })).id;
  ids.a = await makeInstitution(5);
  ids.b = await makeInstitution(5);
  emailOwnerA = `a-${rnd()}@exemplo.com`;
  ids.ownerA = (await prisma.clientUser.create({ data: { institutionId: ids.a, name: "Ana", email: emailOwnerA, role: "OWNER" } })).id;
  ids.memberA = (await prisma.clientUser.create({ data: { institutionId: ids.a, name: "Membro A", email: `ma-${rnd()}@exemplo.com`, role: "MEMBER" } })).id;
  ids.ownerB = (await prisma.clientUser.create({ data: { institutionId: ids.b, name: "Bia", email: `b-${rnd()}@exemplo.com`, role: "OWNER" } })).id;
  ids.memberB = (await prisma.clientUser.create({ data: { institutionId: ids.b, name: "Membro B", email: `mb-${rnd()}@exemplo.com`, role: "MEMBER" } })).id;
  ids.eqB = (await prisma.equipment.create({ data: eqData(ids.b, "Do B") })).id;
  current.value = sessionOf(ids.a, ids.ownerA);
});

afterAll(async () => {
  await prisma.subscription.deleteMany({ where: { institutionId: { in: created } } });
  await prisma.institution.deleteMany({ where: { id: { in: created } } });
  await prisma.planTier.delete({ where: { id: tierId } });
});

describe("isolamento entre instituições", () => {
  it("getEquipment de outra instituição devolve null", async () => {
    expect(await getEquipment(ids.a, ids.eqB)).toBeNull();
    expect((await getEquipment(ids.b, ids.eqB))?.name).toBe("Do B");
    expect(await listEquipment(ids.a, {})).toHaveLength(0);
  });

  it("updateEquipmentAction com id de outra instituição: não encontrado e nada muda", async () => {
    const r = await updateEquipmentAction(ids.eqB, form({ type: "OTHER", name: "Invadido" }));
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/não encontrado/i) });
    expect((await prisma.equipment.findUniqueOrThrow({ where: { id: ids.eqB } })).name).toBe("Do B");
  });

  it("archiveEquipmentAction com id de outra instituição: não encontrado e nada muda", async () => {
    const r = await archiveEquipmentAction(ids.eqB);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/não encontrado/i) });
    expect((await prisma.equipment.findUniqueOrThrow({ where: { id: ids.eqB } })).archivedAt).toBeNull();
  });

  it("removeMemberAction com usuário de outra instituição: não encontrado e nada muda", async () => {
    const r = await removeMemberAction(ids.memberB);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/não encontrado/i) });
    const u = await prisma.clientUser.findUniqueOrThrow({ where: { id: ids.memberB } });
    expect(u.removedAt).toBeNull();
    expect(u.sessionVersion).toBe(0);
  });

  it("remover membro da própria instituição invalida a sessão (versão nova)", async () => {
    expect(await removeMemberAction(ids.memberA)).toEqual({ ok: true });
    const u = await prisma.clientUser.findUniqueOrThrow({ where: { id: ids.memberA } });
    expect(u.removedAt).not.toBeNull();
    expect(u.sessionVersion).toBe(1);
  });

  it("dono não remove a si mesmo; membro não convida nem remove", async () => {
    expect(await removeMemberAction(ids.ownerA)).toMatchObject({ ok: false });
    current.value = sessionOf(ids.a, ids.memberA, "MEMBER");
    expect(await removeMemberAction(ids.ownerA)).toMatchObject({ ok: false });
    expect(await inviteMemberAction(form({ name: "Novo Nome", email: `n-${rnd()}@exemplo.com` }))).toMatchObject({ ok: false });
    current.value = sessionOf(ids.a, ids.ownerA);
    expect((await prisma.clientUser.findUniqueOrThrow({ where: { id: ids.ownerA } })).removedAt).toBeNull();
  });
});

describe("limite de equipamentos", () => {
  it("sexto equipamento é recusado; arquivar libera vaga", async () => {
    for (let i = 1; i <= 5; i++) {
      expect(await addEquipmentAction(form({ type: "SIMULATOR", name: `Eq ${i}` }))).toEqual({ ok: true });
    }
    const sixth = await addEquipmentAction(form({ type: "SIMULATOR", name: "Eq 6" }));
    expect(sixth).toEqual({ ok: false, error: "Sua faixa cobre até 5 equipamentos. Arquive um ou fale conosco para mudar de faixa." });

    const [first] = await listEquipment(ids.a, {});
    expect(await archiveEquipmentAction(first.id)).toEqual({ ok: true });
    expect(await listEquipment(ids.a, {})).toHaveLength(4);
    expect(await listEquipment(ids.a, { archived: true })).toHaveLength(1);
    expect(await addEquipmentAction(form({ type: "SIMULATOR", name: "Eq 6" }))).toEqual({ ok: true });
    // arquivado fica somente leitura
    expect(await updateEquipmentAction(first.id, form({ type: "OTHER", name: "Mudou" }))).toMatchObject({ ok: false });
  });

  it("a adição espera o bloqueio da linha da instituição (serializa adições simultâneas)", async () => {
    const id = await makeInstitution(3);
    current.value = sessionOf(id, ids.ownerA);
    let pending: Promise<unknown> | undefined;
    let finished = false;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Institution" WHERE id = ${id} FOR UPDATE`;
      pending = addEquipmentAction(form({ type: "SIMULATOR", name: "Espera" })).then(() => (finished = true));
      await new Promise((r) => setTimeout(r, 400));
      expect(finished).toBe(false);
      expect(await tx.equipment.count({ where: { institutionId: id } })).toBe(0);
    });
    await pending;
    expect(await prisma.equipment.count({ where: { institutionId: id } })).toBe(1);
    current.value = sessionOf(ids.a, ids.ownerA);
  });

  it("duas adições paralelas no limite: só uma passa", async () => {
    const id = await makeInstitution(3);
    await prisma.equipment.createMany({ data: [eqData(id, "1"), eqData(id, "2")] });
    current.value = sessionOf(id, ids.ownerA);
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => addEquipmentAction(form({ type: "SIMULATOR", name: `P${i}` }))));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.equipment.count({ where: { institutionId: id, archivedAt: null } })).toBe(3);
    current.value = sessionOf(ids.a, ids.ownerA);
  });
});

describe("plano sem escrita", () => {
  it("vencido: recusa; pendente: recusa; consulta continua", async () => {
    const expired = await makeInstitution(5, "EXPIRED");
    current.value = sessionOf(expired, ids.ownerA);
    expect(await addEquipmentAction(form({ type: "SIMULATOR", name: "X" }))).toEqual({ ok: false, error: "Plano vencido: a área está só para consulta." });
    expect((await getOverview(expired, new Date())).subscription?.status).toBe("EXPIRED");

    const pending = await makeInstitution(5, "PENDING");
    current.value = sessionOf(pending, ids.ownerA);
    expect(await addEquipmentAction(form({ type: "SIMULATOR", name: "X" }))).toEqual({ ok: false, error: "Seu plano ainda não está ativo: conclua o pagamento para usar a área." });
    current.value = sessionOf(ids.a, ids.ownerA);
  });
});

describe("convite", () => {
  it("e-mail de outra instituição, de membro ativo, e restauração de removido", async () => {
    const other = await prisma.clientUser.findUniqueOrThrow({ where: { id: ids.ownerB } });
    expect(await inviteMemberAction(form({ name: "Fulano Silva", email: other.email }))).toEqual({ ok: false, error: "Este e-mail já está cadastrado em outra instituição." });
    expect(await inviteMemberAction(form({ name: "Ana Dona", email: emailOwnerA }))).toEqual({ ok: false, error: "Esta pessoa já faz parte da equipe." });

    const removed = await prisma.clientUser.findUniqueOrThrow({ where: { id: ids.memberA } });
    sent.mockResolvedValue(true);
    expect(await inviteMemberAction(form({ name: "Membro A", email: removed.email }))).toEqual({ ok: true });
    const back = await prisma.clientUser.findUniqueOrThrow({ where: { id: ids.memberA } });
    expect(back.removedAt).toBeNull();
    expect(back.role).toBe("MEMBER");
    expect(sent).toHaveBeenCalledTimes(1);

    const fresh = `novo-${rnd()}@exemplo.com`;
    expect(await inviteMemberAction(form({ name: "Pessoa Nova", email: fresh }))).toEqual({ ok: true });
    expect((await prisma.clientUser.findUniqueOrThrow({ where: { email: fresh } })).institutionId).toBe(ids.a);
  });
});

describe("próxima revisão", () => {
  it("vem da preventiva agendada no futuro, da própria instituição", async () => {
    const id = await makeInstitution(5);
    const other = await makeInstitution(5);
    const now = new Date();
    const day = 86_400_000;
    const t = (institutionId: string, scheduledFor: Date | null, extra: Record<string, unknown> = {}) =>
      prisma.ticket.create({ data: { institutionId, type: "PREVENTIVE", status: "SCHEDULED", title: "Rev", description: "d", scheduledFor, ...extra } });

    expect((await getOverview(id, now)).nextRevision).toBeNull();

    await t(id, new Date(now.getTime() - 2 * day)); // passada
    await t(other, new Date(now.getTime() + 3 * day)); // outra instituição
    await t(id, new Date(now.getTime() + 4 * day), { status: "OPEN" }); // não agendada
    await t(id, new Date(now.getTime() + 5 * day), { type: "CORRECTIVE" }); // não preventiva
    expect((await getOverview(id, now)).nextRevision).toBeNull();

    const near = new Date(now.getTime() + 10 * day);
    await t(id, new Date(now.getTime() + 30 * day));
    await t(id, near);
    expect((await getOverview(id, now)).nextRevision?.getTime()).toBe(near.getTime());
    await prisma.ticket.deleteMany({ where: { institutionId: { in: [id, other] } } });
  });
});

describe("convite e remoção: casos de borda", () => {
  it("e-mail que falha (false) mostra o aviso de convite não enviado", async () => {
    sent.mockResolvedValue(false);
    const r = await inviteMemberAction(form({ name: "Pessoa Falha", email: `falha-${rnd()}@exemplo.com` }));
    expect(r).toEqual({ ok: false, error: expect.stringContaining("A pessoa foi adicionada, mas não conseguimos enviar o e-mail") });
    sent.mockResolvedValue(true);
  });

  it("dono com plano CANCELED ainda remove membro", async () => {
    const id = await makeInstitution(5, "ACTIVE");
    await prisma.subscription.updateMany({ where: { institutionId: id }, data: { status: "CANCELED" } });
    const owner = await prisma.clientUser.create({ data: { institutionId: id, name: "Dono C", email: `dc-${rnd()}@exemplo.com`, role: "OWNER" } });
    const m = await prisma.clientUser.create({ data: { institutionId: id, name: "Membro C", email: `mc-${rnd()}@exemplo.com`, role: "MEMBER" } });
    current.value = sessionOf(id, owner.id);
    expect(await removeMemberAction(m.id)).toEqual({ ok: true });
    const u = await prisma.clientUser.findUniqueOrThrow({ where: { id: m.id } });
    expect(u.removedAt).not.toBeNull();
    expect(u.sessionVersion).toBe(1);
    // convite continua bloqueado pelo plano
    expect(await inviteMemberAction(form({ name: "Pessoa Nova", email: `x-${rnd()}@exemplo.com` }))).toMatchObject({ ok: false, error: expect.stringMatching(/Plano vencido/) });
    current.value = sessionOf(ids.a, ids.ownerA);
  });

  it("membro não remove outro membro", async () => {
    const m1 = await prisma.clientUser.create({ data: { institutionId: ids.a, name: "Membro Um", email: `m1-${rnd()}@exemplo.com`, role: "MEMBER" } });
    const m2 = await prisma.clientUser.create({ data: { institutionId: ids.a, name: "Membro Dois", email: `m2-${rnd()}@exemplo.com`, role: "MEMBER" } });
    current.value = sessionOf(ids.a, m1.id, "MEMBER");
    expect(await removeMemberAction(m2.id)).toEqual({ ok: false, error: "Só o responsável da instituição pode fazer isso." });
    expect((await prisma.clientUser.findUniqueOrThrow({ where: { id: m2.id } })).removedAt).toBeNull();
    current.value = sessionOf(ids.a, ids.ownerA);
  });
});
