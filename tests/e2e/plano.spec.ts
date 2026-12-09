import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, getDb, loginLinkForEmail, test, uniqueIp } from "./helpers/link-escola";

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

/** Assina o Essencial mensal pelo site, com o cartão de teste. Devolve o e-mail do responsável. */
async function assinarEssencial(page: Page): Promise<string> {
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `plano-${unique}@exemplo.com`;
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
  await page.locator("#s-owner-email").fill(email);
  await page.locator("#s-owner-phone").fill("11987654321");
  await page.getByRole("button", { name: "Continuar" }).click();

  await page.getByLabel(/Mensal no cartão/).check();
  await page.getByRole("button", { name: "Continuar" }).click();

  await page.getByLabel(/Li e aceito os termos/).check();
  await page.getByRole("button", { name: "Ir para o pagamento" }).click();

  await page.getByRole("button", { name: "Pagar com cartão de teste" }).click();
  await expect(page).toHaveURL(/\/plano-de-manutencao\/pronto\?a=.+&t=.+/);
  await expect(page.getByRole("heading", { name: "Assinatura ativa" })).toBeVisible();
  return email;
}

test("assina o Essencial mensal com cartão de teste", async ({ page }) => {
  await assinarEssencial(page);
});

test("fluxo completo: assina, cadastra equipamento, abre chamado, o painel atende e a escola vê a economia", async ({ page, browser }) => {
  const email = await assinarEssencial(page);
  const prisma = await getDb();
  const { deleteTicketPhoto } = await import("../../src/lib/storage");
  const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "admin@simumed.local";
  const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "troque-esta-senha";
  const equipName = `Simulador E2E ${Date.now().toString(36)}`;
  try {
    // entra pela área da escola: o GET só mostra o botão, o POST gasta o link
    const link = await loginLinkForEmail(email);
    await page.goto(link);
    await page.getByRole("button", { name: "Entrar na área da escola" }).click();
    await expect(page).toHaveURL(/\/area-da-escola\/?$/);
    await expect(page.getByText("Economia no ano")).toBeVisible();

    // o mesmo link, usado outra vez (outro navegador), é recusado
    const second = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": uniqueIp() } });
    try {
      const p2 = await second.newPage();
      await p2.goto(new URL(link, "http://localhost:3100").toString());
      await p2.getByRole("button", { name: "Entrar na área da escola" }).click();
      await expect(p2.getByText("Link vencido ou já usado")).toBeVisible();
    } finally {
      await second.close();
    }

    // cadastra 1 equipamento
    await page.goto("/area-da-escola/equipamentos");
    await page.locator("#novo-name").fill(equipName);
    await page.getByRole("button", { name: "Adicionar equipamento" }).click();
    await expect(page.getByRole("link", { name: equipName })).toBeVisible();

    // abre um chamado corretivo com uma foto
    await page.goto("/area-da-escola/chamados/novo");
    await page.locator("#c-eq").selectOption({ label: equipName });
    await page.locator("#c-title").fill("Painel do simulador apagado");
    await page.locator("#c-desc").fill("O painel não acende desde ontem.");
    await page.locator("#c-photos").setInputFiles(path.resolve(process.cwd(), "tests/fixtures/foto-teste.jpg"));
    const submit = page.getByRole("button", { name: "Enviar chamado" });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page).toHaveURL(/\/area-da-escola\/chamados\/\d+$/);
    const numero = page.url().match(/\/chamados\/(\d+)$/)![1];
    await expect(page.getByAltText("Foto anexada ao chamado")).toBeVisible();

    // painel: responde, agenda e registra o atendimento com peça
    const admin = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": uniqueIp() } });
    try {
      const ap = await admin.newPage();
      ap.on("dialog", (d) => void d.accept());
      await ap.goto("http://localhost:3100/admin/login");
      await ap.locator("#email").fill(adminEmail);
      await ap.locator("#password").fill(adminPassword);
      await ap.getByRole("button", { name: "Entrar" }).click();
      await expect(ap.getByRole("heading", { name: "Resumo" })).toBeVisible();

      await ap.goto(`http://localhost:3100/admin/chamados/${numero}`);
      await expect(ap.getByRole("heading", { name: /Painel do simulador apagado/ })).toBeVisible();
      await ap.locator("#sm-body").fill("Recebemos o chamado. Vamos até a escola na data combinada.");
      await ap.getByRole("button", { name: "Enviar", exact: true }).click();
      await expect(ap.getByText("Mensagem registrada.")).toBeVisible();

      const visit = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
      await ap.getByLabel("Agendar visita").fill(visit);
      await ap.getByRole("button", { name: "Agendar", exact: true }).click();
      await expect(ap.getByText("Feito.").first()).toBeVisible();

      await ap.locator("#tk-tech").fill("Técnico Teste");
      await ap.locator("#tk-desc").fill("Troca da fonte do painel.");
      await ap.locator("#tk-labor").fill("200,00");
      await ap.getByRole("button", { name: "Adicionar peça" }).click();
      await ap.getByLabel("Descrição da peça").fill("Fonte 12V");
      await ap.getByLabel("Valor cheio (R$)").fill("150,00");
      await ap.getByLabel("Valor com desconto (R$)").fill("127,50");
      await ap.getByRole("button", { name: "Registrar atendimento" }).click();
      await expect(ap.getByText("Atendimento registrado.")).toBeVisible();
    } finally {
      await admin.close();
    }

    // na área da escola: o equipamento mostra o atendimento e a economia é maior que zero
    await page.goto("/area-da-escola/equipamentos");
    await page.getByRole("link", { name: equipName }).click();
    await expect(page.getByText("Troca da fonte do painel.")).toBeVisible();
    await expect(page.getByText("Fonte 12V")).toBeVisible();
    await page.goto("/area-da-escola");
    const savings = await page.locator("div.card", { hasText: "Economia no ano" }).locator("p.num").innerText();
    expect(savings.replace(/\D/g, "")).not.toBe("");
    expect(Number(savings.replace(/\D/g, ""))).toBeGreaterThan(0);
    await page.goto(`/area-da-escola/chamados/${numero}`);
    await expect(page.getByText("Recebemos o chamado.")).toBeVisible();
  } finally {
    const user = await prisma.clientUser.findFirst({ where: { email }, select: { institutionId: true } });
    if (user) {
      const msgs = await prisma.ticketMessage.findMany({ where: { ticket: { institutionId: user.institutionId } }, select: { attachments: true } });
      for (const k of msgs.flatMap((m) => m.attachments)) await deleteTicketPhoto(k);
      await prisma.subscription.deleteMany({ where: { institutionId: user.institutionId } });
      await prisma.institution.delete({ where: { id: user.institutionId } });
    }
    await prisma.$disconnect();
  }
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
