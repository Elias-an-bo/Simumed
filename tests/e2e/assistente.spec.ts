import { expect, test } from "@playwright/test";

test("assistente responde dúvidas e procura produtos sem acento", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir atendimento" }).click();
  const chat = page.getByRole("dialog", { name: "Atendimento Simumed" });
  await expect(chat).toBeVisible();

  await chat.getByRole("button", { name: "Prazo e frete" }).click();
  await expect(chat.getByText(/informa o CEP/)).toBeVisible();
  await expect(chat.getByRole("link", { name: "Entrega e frete" })).toBeVisible();

  await chat.getByLabel("Sua pergunta").fill("voces tem microscopio binocular?");
  await chat.getByLabel("Sua pergunta").press("Enter");
  const result = chat.locator("a[href^='/produtos/']").first();
  await expect(result).toContainText(/Microsc[óo]pio/i);
  await result.click();
  await expect(page).toHaveURL(/\/produtos\//);
  await expect(chat).toBeHidden();

  // Esc fecha e devolve o foco ao botão
  await page.getByRole("button", { name: "Abrir atendimento" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Atendimento Simumed" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Abrir atendimento" })).toBeFocused();
});
