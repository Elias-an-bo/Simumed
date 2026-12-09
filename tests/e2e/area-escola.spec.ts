import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, getDb, loginLinkFor, test } from "./helpers/link-escola";

const EXPIRED_MSG = "Plano vencido: a área está só para consulta.";

/** Escola própria, com plano ativo, 1 equipamento e 1 chamado; entra pelo link de acesso gravado direto no banco. */
async function seed() {
  const prisma = await getDb();
  const tag = randomBytes(4).toString("hex");
  const tier = await prisma.planTier.findFirstOrThrow({ orderBy: { position: "asc" } });
  const inst = await prisma.institution.create({
    data: { name: `Escola Área ${tag}`, legalName: "E2E LTDA", cnpj: String(Date.now()).padStart(14, "6").slice(-14), cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  const sub = await prisma.subscription.create({
    data: {
      accessToken: `e2e-${tag}-${Date.now()}`, institutionId: inst.id, tierId: tier.id, tierName: tier.name, priceCents: 39000, equipmentLimit: 5,
      revisionsPerYear: 2, partsDiscountPercent: 5, billing: "MONTHLY_CARD", status: "ACTIVE", mpPreapprovalId: `pre-${tag}`, graceDays: 30, minMonths: 6,
      startedAt: new Date(Date.now() - 60 * 86_400_000), graceEndsAt: new Date(Date.now() - 30 * 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      termsVersion: "v1", termsAcceptedAt: new Date(),
    },
  });
  const user = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Ana E2E Souza", email: `e2e-${tag}@exemplo.com`, role: "OWNER" } });
  const equipment = await prisma.equipment.create({ data: { institutionId: inst.id, type: "SIMULATOR", name: `Simulador ${tag}`, coveredSince: new Date() } });
  const ticket = await prisma.ticket.create({
    data: { institutionId: inst.id, equipmentId: equipment.id, openedById: user.id, type: "CORRECTIVE", title: `Chamado ${tag}`, description: "Não liga.", status: "OPEN" },
  });
  return { prisma, inst, sub, user, equipment, ticket, tag };
}

async function enter(page: Page, userId: string) {
  await page.goto(await loginLinkFor(userId));
  await page.getByRole("button", { name: "Entrar na área da escola" }).click();
  await expect(page).toHaveURL(/\/area-da-escola\/?$/);
}

async function cleanup(s: Awaited<ReturnType<typeof seed>>) {
  await s.prisma.subscription.deleteMany({ where: { institutionId: s.inst.id } });
  await s.prisma.institution.delete({ where: { id: s.inst.id } });
  await s.prisma.$disconnect();
}

test("área da escola com plano ativo: início, equipamentos, chamados, pagamentos e equipe", async ({ page }) => {
  const s = await seed();
  try {
    await enter(page, s.user.id);
    await expect(page.getByRole("heading", { name: "Olá, Ana" })).toBeVisible();
    await expect(page.getByText("Situação do plano")).toBeVisible();
    await expect(page.getByText("1 de 5")).toBeVisible();
    await expect(page.getByText(EXPIRED_MSG)).toHaveCount(0);

    await page.goto("/area-da-escola/equipamentos");
    await expect(page.getByRole("heading", { name: "Equipamentos", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: `Simulador ${s.tag}` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Adicionar equipamento" })).toBeVisible();

    await page.goto("/area-da-escola/chamados");
    await expect(page.getByRole("heading", { name: "Chamados", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`Chamado ${s.tag}`) })).toBeVisible();
    await expect(page.getByRole("link", { name: "Abrir chamado" })).toBeVisible();

    await page.goto("/area-da-escola/pagamentos");
    await expect(page.getByRole("heading", { name: "Pagamentos" })).toBeVisible();

    await page.goto("/area-da-escola/equipe");
    await expect(page.getByRole("heading", { name: "Equipe" })).toBeVisible();
    await expect(page.getByText("Ana E2E Souza", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar convite" })).toBeVisible();
  } finally {
    await cleanup(s);
  }
});

test("área da escola com plano vencido: só consulta e ação de escrita recusada", async ({ page }) => {
  const s = await seed();
  try {
    await enter(page, s.user.id);

    // formulário aberto enquanto o plano ainda era válido; o plano vence antes do envio
    await page.goto("/area-da-escola/equipamentos");
    await page.locator("#novo-name").fill("Equipamento que não deve entrar");
    await s.prisma.subscription.update({ where: { id: s.sub.id }, data: { status: "EXPIRED" } });
    await page.getByRole("button", { name: "Adicionar equipamento" }).click();
    await expect(page.getByRole("alert").filter({ hasText: EXPIRED_MSG })).toBeVisible();
    expect(await s.prisma.equipment.count({ where: { institutionId: s.inst.id } })).toBe(1);

    // as páginas continuam abrindo, com o aviso e sem formulários de escrita
    await page.goto("/area-da-escola");
    await expect(page.getByRole("status").filter({ hasText: EXPIRED_MSG })).toBeVisible();
    await page.goto("/area-da-escola/equipamentos");
    await expect(page.getByRole("status").filter({ hasText: EXPIRED_MSG })).toBeVisible();
    await expect(page.getByRole("link", { name: `Simulador ${s.tag}` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Adicionar equipamento" })).toHaveCount(0);
    await page.goto("/area-da-escola/chamados");
    await expect(page.getByRole("status").filter({ hasText: EXPIRED_MSG })).toBeVisible();
    await expect(page.getByRole("link", { name: "Abrir chamado" })).toHaveCount(0);
    await page.goto("/area-da-escola/pagamentos");
    await expect(page.getByRole("heading", { name: "Pagamentos" })).toBeVisible();
    await page.goto("/area-da-escola/equipe");
    await expect(page.getByRole("status").filter({ hasText: EXPIRED_MSG })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar convite" })).toHaveCount(0);
  } finally {
    await cleanup(s);
  }
});
