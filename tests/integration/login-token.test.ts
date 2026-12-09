import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import { consumeLoginToken, createLoginToken, loginLinkUrl } from "@/lib/escola/login-token";

let institutionId: string;
let userId: string;
let removedId: string;

beforeAll(async () => {
  const cnpj = Array.from({ length: 14 }, () => randomInt(10)).join("");
  const inst = await prisma.institution.create({
    data: { name: "Escola Teste", legalName: "Escola Teste LTDA", cnpj, cep: "01310100", street: "Av. Paulista", streetNumber: "1", district: "Bela Vista", city: "São Paulo", state: "SP", phone: "11987654321" },
  });
  institutionId = inst.id;
  const tag = Math.random().toString(36).slice(2);
  userId = (await prisma.clientUser.create({ data: { institutionId, name: "Ana", email: `ana-${tag}@exemplo.com`, role: "OWNER" } })).id;
  removedId = (await prisma.clientUser.create({ data: { institutionId, name: "Rui", email: `rui-${tag}@exemplo.com`, role: "MEMBER", removedAt: new Date() } })).id;
});

afterAll(async () => {
  await prisma.institution.delete({ where: { id: institutionId } });
});

describe("login token", () => {
  it("grava só o hash do token", async () => {
    const token = await createLoginToken(userId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await prisma.loginToken.findMany({ where: { userId } });
    const hash = createHash("sha256").update(token).digest("hex");
    expect(rows.some((r) => r.tokenHash === hash)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(loginLinkUrl(token)).toContain(`/area-da-escola/entrar/confirmar?t=${token}`);
  });

  it("vale uma única vez", async () => {
    const token = await createLoginToken(userId);
    expect(await consumeLoginToken(token)).toEqual({ userId });
    expect(await consumeLoginToken(token)).toBeNull();
  });

  it("vence após 15 minutos", async () => {
    const now = new Date();
    const token = await createLoginToken(userId, now);
    expect(await consumeLoginToken(token, new Date(now.getTime() + 16 * 60_000))).toBeNull();
    const ok = await createLoginToken(userId, now);
    expect(await consumeLoginToken(ok, new Date(now.getTime() + 14 * 60_000))).toEqual({ userId });
  });

  it("usuário removido não entra", async () => {
    const token = await createLoginToken(removedId);
    expect(await consumeLoginToken(token)).toBeNull();
  });

  it("token desconhecido não entra", async () => {
    expect(await consumeLoginToken("nao-existe")).toBeNull();
  });

  it("duas chamadas simultâneas: só uma entra", async () => {
    const token = await createLoginToken(userId);
    const results = await Promise.all([consumeLoginToken(token), consumeLoginToken(token)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});
