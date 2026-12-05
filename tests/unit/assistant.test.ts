import { describe, expect, it } from "vitest";
import { keywords, normalize, reply } from "@/lib/assistant/brain";
import { rankProducts } from "@/lib/assistant/search";

const facts = { pixDiscountPercent: 5, maxInstallments: 10, hasWhatsapp: true, email: "comercial@simumed.com.br" };
const hrefs = (r: ReturnType<typeof reply>) => (r.links ?? []).map((l) => l.href);

describe("assistente: entende a pergunta", () => {
  it("normaliza acentos, maiúsculas e espaços", () => {
    expect(normalize("  Microscópio   BINOCULAR, Manutenção! ")).toBe("microscopio binocular manutencao");
  });

  it("frete e prazo de entrega", () => {
    const r = reply("Qual o prazo de entrega para Recife?", facts);
    expect(r.text).toMatch(/CEP/);
    expect(hrefs(r)).toContain("/entrega");
    expect(r.search).toBeUndefined();
  });

  it("formas de pagamento usam os números da loja", () => {
    const r = reply("aceita pix ou parcela no cartão?", facts);
    expect(r.text).toContain("5%");
    expect(r.text).toContain("10×");
  });

  it("garantia, trocas, manutenção, softwares e orçamento institucional", () => {
    expect(hrefs(reply("tem garantia?", facts))).toContain("/garantia");
    expect(hrefs(reply("quero devolver, me arrependi", facts))).toContain("/trocas-e-devolucoes");
    expect(hrefs(reply("vocês consertam manequim quebrado?", facts))).toContain("/manutencao");
    expect(hrefs(reply("software de debriefing ACLS", facts))).toContain("/softwares");
    expect(hrefs(reply("preciso de orçamento com CNPJ para a faculdade", facts))).toContain("/orcamento");
  });

  it("pedido de atendente passa para o WhatsApp", () => {
    expect(reply("quero falar com um atendente", facts).handoff).toBe(true);
    expect(reply("chama no whatsapp", facts).handoff).toBe(true);
  });

  it("o resto vira busca no catálogo, só com as palavras que importam", () => {
    const r = reply("Vocês têm microscópio binocular?", facts);
    expect(r.search).toBe("microscopio binocular");
    expect(reply("quanto custa o esqueleto humano", facts).search).toBe("esqueleto humano");
  });

  it("saudação e mensagem vazia oferecem atalhos, sem buscar", () => {
    const r = reply("Olá, bom dia!", facts);
    expect(r.search).toBeUndefined();
    expect(r.chips?.length).toBeGreaterThan(2);
    expect(reply("   ", facts).chips?.length).toBeGreaterThan(2);
  });

  it("sem WhatsApp cadastrado, encaminha para o contato por e-mail", () => {
    const r = reply("quero falar com atendente", { ...facts, hasWhatsapp: false });
    expect(r.handoff).toBeFalsy();
    expect(hrefs(r)).toContain("/contato");
  });

  it("palavras-chave: tira plurais e palavras vazias", () => {
    expect(keywords("queria ver os simuladores de injeções")).toEqual(["simulador", "injecao"]);
    expect(keywords("modelos de torsos")).toEqual(["modelo", "torso"]);
  });
});

describe("assistente: busca no catálogo", () => {
  const items = [
    { name: "Microscópio biológico binocular com óptica infinita", sku: "SM-1" },
    { name: "Microscópio estereoscópio trinocular", sku: "SM-2" },
    { name: "Esqueleto humano 170 cm", sku: "SM-3" },
    { name: "Simulador de injeção intramuscular", sku: "SM-4" },
  ];
  it("ignora acentos e prefere quem tem todas as palavras", () => {
    expect(rankProducts(items, "microscopio binocular").map((i) => i.sku)).toEqual(["SM-1"]);
    expect(rankProducts(items, "microscopios").map((i) => i.sku)).toEqual(["SM-1", "SM-2"]);
    expect(rankProducts(items, "injecao").map((i) => i.sku)).toEqual(["SM-4"]);
  });
  it("acha pelo código e devolve vazio quando nada bate", () => {
    expect(rankProducts(items, "sm-3").map((i) => i.sku)).toEqual(["SM-3"]);
    expect(rankProducts(items, "autoclave")).toEqual([]);
  });
  it("respeita o limite", () => {
    expect(rankProducts(items, "microscopio", 1)).toHaveLength(1);
  });
});
