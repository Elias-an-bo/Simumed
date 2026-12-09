import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";

try {
  process.loadEnvFile();
} catch {
  /* sem arquivo de ambiente: usa as variáveis do processo */
}

test("escola vê a página de pagamentos, troca o cartão e cancela depois da permanência", async ({ page }) => {
  const { prisma } = await import("../../src/lib/db");
  const { createLoginToken, loginLinkUrl } = await import("../../src/lib/escola/login-token");
  const tag = randomBytes(4).toString("hex");
  const tier = await prisma.planTier.findFirstOrThrow({ orderBy: { position: "asc" } });
  const cnpj = String(Date.now()).padStart(14, "8").slice(-14);
  const inst = await prisma.institution.create({
    data: { name: `Escola Pag ${tag}`, legalName: "E2E LTDA", cnpj, cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  try {
    const sub = await prisma.subscription.create({
      data: {
        accessToken: `e2e-${tag}-${Date.now()}`, institutionId: inst.id, tierId: tier.id, tierName: tier.name, priceCents: 39000, equipmentLimit: 5,
        revisionsPerYear: 2, partsDiscountPercent: 5, billing: "MONTHLY_CARD", status: "ACTIVE", mpPreapprovalId: `pre-${tag}`, graceDays: 30, minMonths: 6,
        startedAt: new Date(Date.now() - 200 * 86_400_000), minTermEndsAt: new Date(Date.now() - 86_400_000), termsVersion: "v1", termsAcceptedAt: new Date(),
      },
    });
    const user = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Ana E2E Souza", email: `e2e-${tag}@exemplo.com`, role: "OWNER" } });
    const url = new URL(loginLinkUrl(await createLoginToken(user.id)));
    await page.goto(url.pathname + url.search);
    await page.getByRole("button", { name: "Entrar na área da escola" }).click();
    await expect(page).toHaveURL(/\/area-da-escola\/?$/);

    await page.goto("/area-da-escola/pagamentos");
    await expect(page.getByRole("heading", { name: "Pagamentos" })).toBeVisible();
    await expect(page.getByText("Nenhuma fatura até agora.")).toBeVisible();

    await page.getByRole("button", { name: "Pagar com cartão de teste" }).click();
    await expect(page.getByText("Cartão atualizado. As próximas cobranças usarão o novo cartão.")).toBeVisible();

    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Cancelar o plano" }).click();
    await expect(page).toHaveURL(/\/area-da-escola\/?$/);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe("CANCELED");
  } finally {
    await prisma.subscription.deleteMany({ where: { institutionId: inst.id } });
    await prisma.institution.delete({ where: { id: inst.id } });
    await prisma.$disconnect();
  }
});
