import { expect, test } from "@playwright/test";

test("página inicial: microscópio 3D e vitrine giratória", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");

  await expect(page.locator(".microscope-canvas")).toBeVisible();

  const vitrine = page.getByRole("region", { name: "Vitrine Simumed" });
  await vitrine.scrollIntoViewIfNeeded();
  const status = vitrine.locator(".showcase-status");
  await vitrine.getByRole("button", { name: "Pausar a vitrine" }).click();
  await expect(vitrine.getByRole("button", { name: "Girar a vitrine" })).toHaveAttribute("aria-pressed", "true");

  const before = (await status.textContent()) ?? "";
  const total = Number(before.match(/de (\d+)/)?.[1]);
  const index = Number(before.match(/^(\d+)/)?.[1]);
  expect(total).toBeGreaterThanOrEqual(3);
  await vitrine.getByRole("button", { name: "Próximo produto" }).click();
  await expect(status).toHaveText(new RegExp(`^${(index % total) + 1} de ${total}:`));
  await expect(status).toHaveAttribute("aria-live", "polite");

  // o cartão da frente leva ao produto
  await page.waitForTimeout(600);
  await vitrine.locator(".showcase-card[data-front='true'] a").click();
  await expect(page).toHaveURL(/\/produtos\//);
  expect(errors).toEqual([]);
});
