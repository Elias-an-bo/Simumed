import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomInt } from "node:crypto";
import sharp from "sharp";
import { prisma } from "@/lib/db";
import { deleteTicketPhoto } from "@/lib/storage";

const sentOpened = vi.fn();
const sentStore = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/plano/emails", () => ({
  sendTicketOpened: (...a: unknown[]) => sentOpened(...a),
  sendTicketUpdated: async () => true,
  sendTicketMessageToStore: (...a: unknown[]) => sentStore(...a),
}));

type SchoolSession = { user: { id: string; name: string; email: string; role: "OWNER" | "MEMBER" }; institution: { id: string; name: string } } | null;
const school: { value: SchoolSession } = { value: null };
const admin: { value: { id: string } | null } = { value: null };
vi.mock("@/lib/escola/session", () => ({
  requireSchool: async () => school.value,
  getSchoolSession: async () => school.value,
}));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => admin.value }));

import { addSchoolMessage, getTicket, listTickets, openTicket } from "@/lib/escola/chamados";
import { GET as getFoto } from "@/app/api/chamados/foto/[key]/route";

const rnd = () => Math.random().toString(36).slice(2);
const cnpj = () => Array.from({ length: 14 }, () => randomInt(10)).join("");
const DAY = 86_400_000;
const NOW = new Date();

const png = (w = 60, h = 40) => sharp({ create: { width: w, height: h, channels: 3, background: "#aa3322" } }).png().toBuffer();
const photo = async (name = "a.png") => new File([new Uint8Array(await png())], name, { type: "image/png" });
const fakePdf = () => new File([new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF")], "foto.jpg", { type: "image/jpeg" });

let tierId: string;
const created: string[] = [];
const keys: string[] = [];
const ids = {} as { a: string; b: string; exp: string; userA: string; userB: string; userExp: string; eqA: string; eqB: string; eqExp: string };

async function makeInstitution(status: "ACTIVE" | "EXPIRED", graceDaysLeft: number) {
  const inst = await prisma.institution.create({
    data: { name: `Escola ${rnd()}`, legalName: "X LTDA", cnpj: cnpj(), cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  created.push(inst.id);
  await prisma.subscription.create({
    data: {
      accessToken: rnd() + Date.now(), institutionId: inst.id, tierId, tierName: "T", priceCents: 1000, equipmentLimit: 5,
      revisionsPerYear: 2, partsDiscountPercent: 5, billing: "MONTHLY_CARD", status, graceDays: 30, minMonths: 6,
      startedAt: new Date(NOW.getTime() - 10 * DAY), graceEndsAt: new Date(NOW.getTime() + graceDaysLeft * DAY),
      termsVersion: "v1", termsAcceptedAt: new Date(),
    },
  });
  const user = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Ana Souza", email: `u-${rnd()}@exemplo.com`, role: "OWNER" } });
  const eq = await prisma.equipment.create({ data: { institutionId: inst.id, type: "SIMULATOR", name: "Simulador", coveredSince: new Date() } });
  return { id: inst.id, userId: user.id, eqId: eq.id };
}
const asSchool = (instId: string, userId: string) => {
  school.value = { user: { id: userId, name: "Ana Souza", email: "a@x.com", role: "OWNER" }, institution: { id: instId, name: "I" } };
  admin.value = null;
};
const input = (over: Record<string, unknown> = {}) => ({ type: "CORRECTIVE" as const, title: "Não liga", description: "O simulador não liga mais.", photos: [] as File[], ...over });
const keyOf = (t: { messages: { attachments: string[] }[] }) => t.messages.flatMap((m) => m.attachments);
const route = (key: string) => getFoto(new Request("http://x/api/chamados/foto/" + key), { params: Promise.resolve({ key }) });

beforeAll(async () => {
  tierId = (await prisma.planTier.create({ data: { slug: `t-${rnd()}`, name: "T", equipmentLimit: 5, monthlyCents: 1000, annualCents: 10000, partsDiscountPercent: 5, position: 99 } })).id;
  const a = await makeInstitution("ACTIVE", -5); // carência já passou
  const b = await makeInstitution("ACTIVE", 20); // ainda em carência
  const e = await makeInstitution("EXPIRED", -5);
  Object.assign(ids, { a: a.id, userA: a.userId, eqA: a.eqId, b: b.id, userB: b.userId, eqB: b.eqId, exp: e.id, userExp: e.userId, eqExp: e.eqId });
});
beforeEach(() => {
  sentOpened.mockReset();
  sentStore.mockReset();
  asSchool(ids.a, ids.userA);
});
afterAll(async () => {
  for (const k of keys) await deleteTicketPhoto(k);
  await prisma.subscription.deleteMany({ where: { institutionId: { in: created } } });
  await prisma.institution.deleteMany({ where: { id: { in: created } } });
  await prisma.planTier.delete({ where: { id: tierId } });
});

describe("openTicket", () => {
  it("abre chamado com foto, primeira mensagem e e-mails", async () => {
    const r = await openTicket(ids.a, ids.userA, input({ equipmentId: ids.eqA, photos: [await photo()] }), NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const t = await getTicket(ids.a, r.number);
    expect(t?.inGracePeriod).toBe(false);
    expect(t?.messages).toHaveLength(1);
    expect(t?.messages[0].attachments[0]).toMatch(/^chamado-[0-9a-f]{32}\.webp$/);
    keys.push(...keyOf(t!));
    expect(sentOpened).toHaveBeenCalledTimes(1);
    expect(sentStore).toHaveBeenCalledTimes(1);
  });

  it("corretivo na carência fica com inGracePeriod = true; dúvida não", async () => {
    asSchool(ids.b, ids.userB);
    const c = await openTicket(ids.b, ids.userB, input(), NOW);
    const q = await openTicket(ids.b, ids.userB, input({ type: "QUESTION" }), NOW);
    expect(c.ok && q.ok).toBe(true);
    if (!c.ok || !q.ok) return;
    expect((await getTicket(ids.b, c.number))?.inGracePeriod).toBe(true);
    expect((await getTicket(ids.b, q.number))?.inGracePeriod).toBe(false);
    expect(sentOpened.mock.calls[0][2].graceEndsAt).toBeInstanceOf(Date);
    expect(sentOpened.mock.calls[1][2].graceEndsAt ?? null).toBeNull();
  });

  it("PDF com extensão .jpg é recusado e nada é criado", async () => {
    const before = await prisma.ticket.count({ where: { institutionId: ids.a } });
    const r = await openTicket(ids.a, ids.userA, input({ photos: [fakePdf()] }), NOW);
    expect(r.ok).toBe(false);
    expect(await prisma.ticket.count({ where: { institutionId: ids.a } })).toBe(before);
  });

  it("arquivo de 6 MB é recusado", async () => {
    const big = new File([new Uint8Array(6 * 1024 * 1024)], "a.jpg", { type: "image/jpeg" });
    expect((await openTicket(ids.a, ids.userA, input({ photos: [big] }), NOW)).ok).toBe(false);
  });

  it("mais de 3 fotos (4 ou 10) é recusado", async () => {
    for (const n of [4, 10]) {
      const photos = await Promise.all(Array.from({ length: n }, () => photo()));
      expect((await openTicket(ids.a, ids.userA, input({ photos }), NOW)).ok).toBe(false);
    }
  });

  it("uma foto inválida entre válidas não grava nenhuma", async () => {
    const before = await prisma.ticket.count({ where: { institutionId: ids.a } });
    const r = await openTicket(ids.a, ids.userA, input({ photos: [await photo(), fakePdf()] }), NOW);
    expect(r.ok).toBe(false);
    expect(await prisma.ticket.count({ where: { institutionId: ids.a } })).toBe(before);
  });

  it("equipamento de outra instituição é recusado", async () => {
    const before = await prisma.ticket.count();
    const r = await openTicket(ids.a, ids.userA, input({ equipmentId: ids.eqB }), NOW);
    expect(r).toMatchObject({ ok: false, error: "Não encontrado." });
    expect(await prisma.ticket.count()).toBe(before);
  });

  it("usuário de outra instituição é recusado", async () => {
    expect((await openTicket(ids.a, ids.userB, input(), NOW)).ok).toBe(false);
  });

  it("assinatura EXPIRED não abre chamado", async () => {
    asSchool(ids.exp, ids.userExp);
    const r = await openTicket(ids.exp, ids.userExp, input(), NOW);
    expect(r.ok).toBe(false);
    expect(await prisma.ticket.count({ where: { institutionId: ids.exp } })).toBe(0);
  });
});

describe("conversa e isolamento", () => {
  let number: number;
  let key: string;
  beforeAll(async () => {
    asSchool(ids.a, ids.userA);
    const r = await openTicket(ids.a, ids.userA, input({ photos: [await photo()] }), NOW);
    if (!r.ok) throw new Error(r.error);
    number = r.number;
    key = keyOf((await getTicket(ids.a, number))!)[0];
    keys.push(key);
  });

  it("getTicket de outra instituição é null e listTickets não mistura", async () => {
    expect(await getTicket(ids.b, number)).toBeNull();
    expect((await listTickets(ids.b)).some((t) => t.number === number)).toBe(false);
    expect((await listTickets(ids.a, { open: true })).some((t) => t.number === number)).toBe(true);
  });

  it("addSchoolMessage em chamado de outra instituição: não encontrado e nada muda", async () => {
    asSchool(ids.b, ids.userB);
    const r = await addSchoolMessage(ids.b, ids.userB, number, "intruso", []);
    expect(r).toMatchObject({ ok: false, error: "Não encontrado." });
    expect(await prisma.ticketMessage.count({ where: { ticket: { number } } })).toBe(1);
  });

  it("addSchoolMessage com foto e aviso à loja; mensagem interna não aparece", async () => {
    const r = await addSchoolMessage(ids.a, ids.userA, number, "Segue outra foto.", [await photo()]);
    expect(r.ok).toBe(true);
    const t = await prisma.ticket.findFirstOrThrow({ where: { number } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, author: "STAFF", authorName: "Simumed", body: "nota interna", internal: true } });
    const view = await getTicket(ids.a, number);
    expect(view!.messages.map((m) => m.body)).toEqual(["O simulador não liga mais.", "Segue outra foto."]);
    keys.push(...keyOf(view!));
    expect(sentStore).toHaveBeenCalledTimes(1);
  });

  it("addSchoolMessage recusa 4 fotos, foto inválida e plano vencido", async () => {
    const four = await Promise.all([1, 2, 3, 4].map(() => photo()));
    expect((await addSchoolMessage(ids.a, ids.userA, number, "x", four)).ok).toBe(false);
    expect((await addSchoolMessage(ids.a, ids.userA, number, "x", [fakePdf()])).ok).toBe(false);
    asSchool(ids.exp, ids.userExp);
    expect((await addSchoolMessage(ids.exp, ids.userExp, number, "x", [])).ok).toBe(false);
  });

  it("rota da foto: dona 200 com cabeçalhos privados; outra escola 404; sem sessão 404; admin 200", async () => {
    asSchool(ids.a, ids.userA);
    const ok = await route(key);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(ok.headers.get("content-type")).toBe("image/webp");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");

    asSchool(ids.b, ids.userB);
    expect((await route(key)).status).toBe(404);

    school.value = null;
    expect((await route(key)).status).toBe(404);

    admin.value = { id: "adm" };
    expect((await route(key)).status).toBe(200);
    expect((await route("../etc/passwd")).status).toBe(404);
    expect((await route("chamado-" + "0".repeat(32) + ".webp")).status).toBe(404);
  });

  it("foto só de mensagem interna não é servida à escola", async () => {
    const { saveTicketPhoto } = await import("@/lib/storage");
    const k = await saveTicketPhoto(await photo());
    keys.push(k);
    const t = await prisma.ticket.findFirstOrThrow({ where: { number } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, author: "STAFF", authorName: "Simumed", body: "x", attachments: [k], internal: true } });
    asSchool(ids.a, ids.userA);
    expect((await route(k)).status).toBe(404);
  });
});
