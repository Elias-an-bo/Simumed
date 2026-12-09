import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import sharp from "sharp";

// O servidor de teste usa o banco local; o teste cria uma escola própria e entra por um link de acesso gravado direto no banco.
try {
  process.loadEnvFile();
} catch {
  /* sem arquivo de ambiente: usa as variáveis do processo */
}

test("escola abre chamado com foto e cai na conversa sem erro", async ({ page }) => {
  const { prisma } = await import("../../src/lib/db");
  const { createLoginToken, loginLinkUrl } = await import("../../src/lib/escola/login-token");
  const { deleteTicketPhoto } = await import("../../src/lib/storage");
  const tag = randomBytes(4).toString("hex");
  const tier = await prisma.planTier.findFirstOrThrow({ orderBy: { position: "asc" } });
  const cnpj = String(Date.now()).padStart(14, "7").slice(-14);
  const inst = await prisma.institution.create({
    data: { name: `Escola E2E ${tag}`, legalName: "E2E LTDA", cnpj, cep: "01310100", street: "Av", streetNumber: "1", district: "B", city: "SP", state: "SP", phone: "11987654321" },
  });
  try {
    await prisma.subscription.create({
      data: {
        accessToken: `e2e-${tag}-${Date.now()}`, institutionId: inst.id, tierId: tier.id, tierName: tier.name, priceCents: 1000, equipmentLimit: 5,
        revisionsPerYear: 2, partsDiscountPercent: 5, billing: "MONTHLY_CARD", status: "ACTIVE", graceDays: 30, minMonths: 6,
        startedAt: new Date(Date.now() - 60 * 86_400_000), graceEndsAt: new Date(Date.now() - 30 * 86_400_000), termsVersion: "v1", termsAcceptedAt: new Date(),
      },
    });
    const user = await prisma.clientUser.create({ data: { institutionId: inst.id, name: "Ana E2E Souza", email: `e2e-${tag}@exemplo.com`, role: "OWNER" } });
    const url = new URL(loginLinkUrl(await createLoginToken(user.id)));

    // o erro falso aparece só por um instante antes da navegação: registra se algum dia surgiu na página
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.body?.innerText.includes("Não foi possível enviar")) (window as unknown as { __sawErr: boolean }).__sawErr = true;
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await page.goto(url.pathname + url.search);
    await page.getByRole("button", { name: "Entrar na área da escola" }).click();
    await expect(page).toHaveURL(/\/area-da-escola\/?$/);

    await page.goto("/area-da-escola/chamados/novo");
    await page.locator("#c-title").fill("Simulador não liga");
    await page.locator("#c-desc").fill("O simulador não liga desde ontem.");
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#336699" } }).jpeg().toBuffer();
    await page.locator("#c-photos").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: photo });
    const submit = page.getByRole("button", { name: "Enviar chamado" });
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(page).toHaveURL(/\/area-da-escola\/chamados\/\d+$/);
    await expect(page.getByRole("heading", { name: /Simulador não liga/ })).toBeVisible();
    await expect(page.getByText("Não foi possível enviar")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __sawErr?: boolean }).__sawErr ?? false)).toBe(false);
    await expect(page.getByAltText("Foto anexada ao chamado")).toBeVisible();
    expect(await prisma.ticket.count({ where: { institutionId: inst.id } })).toBe(1);
  } finally {
    const msgs = await prisma.ticketMessage.findMany({ where: { ticket: { institutionId: inst.id } }, select: { attachments: true } });
    for (const k of msgs.flatMap((m) => m.attachments)) await deleteTicketPhoto(k);
    await prisma.subscription.deleteMany({ where: { institutionId: inst.id } });
    await prisma.institution.delete({ where: { id: inst.id } });
    await prisma.$disconnect();
  }
});
