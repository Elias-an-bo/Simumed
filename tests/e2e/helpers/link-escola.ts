import { randomInt } from "node:crypto";
import { test as base } from "@playwright/test";

// Os testes usam o mesmo banco local do servidor de teste e gravam o link de acesso direto nele.
try {
  process.loadEnvFile();
} catch {
  /* sem arquivo de ambiente: usa as variáveis do processo */
}

/** Conexão com o banco do teste (carregada só aqui, depois do arquivo de ambiente). */
export async function getDb() {
  const { prisma } = await import("../../../src/lib/db");
  return prisma;
}

/** Caminho + query do link de acesso (GET mostra "Entrar"; o POST gasta o token) de um usuário da escola. */
export async function loginLinkFor(userId: string): Promise<string> {
  const { createLoginToken, loginLinkUrl } = await import("../../../src/lib/escola/login-token");
  const url = new URL(loginLinkUrl(await createLoginToken(userId)));
  return url.pathname + url.search;
}

/** Mesmo que `loginLinkFor`, achando o usuário pelo e-mail (por exemplo, o responsável criado na assinatura). */
export async function loginLinkForEmail(email: string): Promise<string> {
  const prisma = await getDb();
  const user = await prisma.clientUser.findFirstOrThrow({ where: { email } });
  return loginLinkFor(user.id);
}

/** IP de cliente único: o limite de tentativas fica na memória do servidor, por IP, e não deve juntar testes diferentes. */
export function uniqueIp(): string {
  return `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}

/** `test` do Playwright em que cada teste chega ao servidor com um IP próprio (cabeçalho `x-real-ip`, o que `clientIp` lê). */
export const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, use) => {
    await use({ "x-real-ip": uniqueIp() });
  },
});
export { expect } from "@playwright/test";
