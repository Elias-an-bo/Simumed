import { expect, test } from "@playwright/test";

/** CNPJ válido novo a cada execução: um CNPJ com plano ativo é recusado ("já tem um plano ativo"). */
function freshCnpj(): string {
  const base = String(Math.floor(Math.random() * 1e8)).padStart(8, "0") + "0001";
  const digits = base.split("").map(Number);
  const dv = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = digits.slice(0, len).reduce((a, d, i) => a + d * w[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  digits.push(dv(12));
  digits.push(dv(13));
  return digits.join("");
}

test("assina o Essencial mensal com cartão de teste", async ({ page }) => {
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  await page.goto("/plano-de-manutencao");
  await expect(page.getByRole("heading", { name: "Essencial", exact: true })).toBeVisible();
  await page.locator("a[href='/plano-de-manutencao/assinar?faixa=essencial']").click();
  await expect(page).toHaveURL(/\/plano-de-manutencao\/assinar\?faixa=essencial/);

  await page.locator("#s-inst-name").fill("Escola de Teste Automático");
  await page.locator("#s-inst-legal").fill("Escola de Teste Automático Ltda");
  await page.locator("#s-cnpj").fill(freshCnpj());
  await page.locator("#s-cep").fill("01310100");
  await page.locator("#s-street").fill("Avenida Paulista");
  await page.locator("#s-number").fill("1000");
  await page.locator("#s-district").fill("Bela Vista");
  await page.locator("#s-city").fill("São Paulo");
  await page.locator("#s-state").selectOption("SP");
  await page.locator("#s-owner-name").fill("Responsável Teste");
  await page.locator("#s-owner-email").fill(`plano-${unique}@exemplo.com`);
  await page.locator("#s-owner-phone").fill("11987654321");
  await page.getByRole("button", { name: "Continuar" }).click();

  await page.getByLabel(/Mensal no cartão/).check();
  await page.getByRole("button", { name: "Continuar" }).click();

  await page.getByLabel(/Li e aceito os termos/).check();
  await page.getByRole("button", { name: "Ir para o pagamento" }).click();

  await page.getByRole("button", { name: "Pagar com cartão de teste" }).click();
  await expect(page).toHaveURL(/\/plano-de-manutencao\/pronto\?a=.+&t=.+/);
  await expect(page.getByRole("heading", { name: "Assinatura ativa" })).toBeVisible();
});

test("cabeçalho CSP: pagamento só nas páginas de assinatura", async ({ request }) => {
  const scriptSrc = async (path: string) => {
    const r = await request.get(path);
    const csp = r.headers()["content-security-policy"] ?? "";
    expect(csp.split("default-src").length - 1, path).toBe(1); // uma única política, sem soma
    return csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src")) ?? "";
  };
  expect((await scriptSrc("/plano-de-manutencao/assinar?faixa=essencial")).split(" ")).toContain("https:");
  expect((await scriptSrc("/plano-de-manutencao")).split(" ")).not.toContain("https:");
  expect((await scriptSrc("/plano-de-manutencao/termos")).split(" ")).not.toContain("https:");
  expect((await scriptSrc("/checkout")).split(" ")).toContain("https:");
  expect((await scriptSrc("/produtos")).split(" ")).not.toContain("https:");
});
