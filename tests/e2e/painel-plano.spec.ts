import { expect, test, type Page } from "@playwright/test";

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@simumed.local";
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "troque-esta-senha";

async function login(page: Page) {
  await page.goto("/admin/login");
  await page.locator("#email").fill(EMAIL);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: "Resumo" })).toBeVisible();
}

function newCnpj() {
  for (;;) {
    const d = Array.from({ length: 12 }, () => Math.floor(Math.random() * 10));
    const dv = (len: number) => {
      const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      const r = d.slice(0, len).reduce((s, n, i) => s + n * w[i], 0) % 11;
      return r < 2 ? 0 : 11 - r;
    };
    d.push(dv(12));
    d.push(dv(13));
    if (new Set(d).size > 1) return d.join("");
  }
}

test("painel do plano: cria assinatura faturada, baixa a fatura e cancela", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "Plano de manutenção" })).toBeVisible();
  await page.goto("/admin/chamados");
  await expect(page.getByRole("heading", { name: "Chamados" })).toBeVisible();
  await page.goto("/admin/configuracoes");
  await expect(page.getByRole("heading", { name: "Faixas do plano" })).toBeVisible();

  const tag = Date.now().toString(36);
  await page.goto("/admin/assinaturas/nova");
  await page.locator("#n-name").fill(`Escola E2E ${tag}`);
  await page.locator("#n-legalName").fill(`Escola E2E ${tag} LTDA`);
  await page.locator("#n-cnpj").fill(newCnpj());
  await page.locator("#n-cep").fill("01310-100");
  await page.locator("#n-streetNumber").fill("1000");
  await page.locator("#n-street").fill("Avenida Paulista");
  await page.locator("#n-district").fill("Bela Vista");
  await page.locator("#n-city").fill("São Paulo");
  await page.locator("#n-state").fill("SP");
  await page.locator("#n-ownerName").fill("Maria Responsável");
  await page.locator("#n-ownerEmail").fill(`e2e-${tag}@exemplo.com`);
  await page.locator("#n-ownerPhone").fill("(11) 98765-4321");
  await page.getByRole("button", { name: "Criar assinatura e avisar a escola" }).click();

  await expect(page).toHaveURL(/\/admin\/assinaturas\/[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: new RegExp(`Escola E2E ${tag}`) })).toBeVisible();
  await expect(page.getByText("Em aberto").first()).toBeVisible();

  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Baixar" }).click();
  await expect(page.getByText("Paga").first()).toBeVisible();
  await expect(page.getByText("Sem nota fiscal")).toBeVisible();
  await page.getByRole("button", { name: "Marcar nota fiscal emitida" }).click();
  await expect(page.getByText("Nota emitida")).toBeVisible();

  await page.getByLabel("Motivo").fill("teste automatizado");
  await page.getByRole("button", { name: "Cancelar assinatura" }).click();
  await expect(page.getByText("Cancelado").first()).toBeVisible();
});
