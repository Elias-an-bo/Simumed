import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { LOGIN_LIMITS, clearLoginFailures, loginBlocked, recordLoginFailure } from "@/lib/security/login-guard";

describe("trava de tentativas de login (persistente)", () => {
  beforeEach(async () => {
    await prisma.loginAttempt.deleteMany();
  });

  it("bloqueia o IP depois de várias senhas erradas, mesmo trocando de e-mail", async () => {
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) {
      expect(await loginBlocked("1.1.1.1", `a${i}@x.com`)).toBe(false);
      await recordLoginFailure("1.1.1.1", `a${i}@x.com`);
    }
    expect(await loginBlocked("1.1.1.1", "novo@x.com")).toBe(true);
    expect(await loginBlocked("2.2.2.2", "novo@x.com")).toBe(false);
  });

  it("bloqueia o e-mail atacado de vários IPs (força bruta distribuída)", async () => {
    for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) await recordLoginFailure(`10.0.0.${i}`, "dono@simumed.com.br");
    expect(await loginBlocked("9.9.9.9", "DONO@simumed.com.br")).toBe(true);
    expect(await loginBlocked("9.9.9.9", "outro@simumed.com.br")).toBe(false);
  });

  it("tentativas antigas expiram e o acerto limpa o histórico do IP", async () => {
    const old = new Date(Date.now() - LOGIN_LIMITS.windowMs - 1000);
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) await prisma.loginAttempt.create({ data: { ip: "3.3.3.3", email: "x@x.com", createdAt: old } });
    expect(await loginBlocked("3.3.3.3", "x@x.com")).toBe(false);

    for (let i = 0; i < LOGIN_LIMITS.perIp - 1; i++) await recordLoginFailure("4.4.4.4", "y@x.com");
    await clearLoginFailures("4.4.4.4", "y@x.com");
    expect(await prisma.loginAttempt.count({ where: { ip: "4.4.4.4" } })).toBe(0);
  });

  it("não guarda o e-mail em texto puro (minimização de dados)", async () => {
    await recordLoginFailure("5.5.5.5", "alguem@exemplo.com");
    const row = await prisma.loginAttempt.findFirstOrThrow({ where: { ip: "5.5.5.5" } });
    expect(row.email).not.toContain("alguem");
  });
});
