/**
 * Assistente do site, sem IA paga: reconhece as dúvidas frequentes e, no resto, busca no catálogo.
 * Quando precisa de uma pessoa, passa a conversa para o WhatsApp (ou para o contato, se não houver WhatsApp).
 */

export type AssistantFacts = { pixDiscountPercent: number; maxInstallments: number; hasWhatsapp: boolean; email?: string | null };
export type Reply = {
  text: string;
  links?: { href: string; label: string }[];
  /** termos para buscar no catálogo */
  search?: string;
  /** mostrar o botão de continuar no WhatsApp */
  handoff?: boolean;
  chips?: string[];
};

export const STARTER_CHIPS = ["Prazo e frete", "Formas de pagamento", "Orçamento para instituição", "Manutenção", "Falar com atendente"];

export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP = new Set(
  `a o as os um uma uns umas de do da dos das d e ou em no na nos nas num numa para pra pro por com sem sobre ate
   que qual quais quanto quanta quantos custa custam preco precos valor valores tem tem vende vendem vendas voces vcs voce vc
   ai aqui la eu me meu minha meus minhas seu sua nosso nossa queria quero gostaria preciso precisamos procuro procurando
   buscar busco ver comprar compra existe existem algum alguma alguns algumas tipo tipos produto produtos item itens
   oi ola bom boa dia tarde noite favor obrigado obrigada site loja simumed ser esta isso isto esse essa sim nao mais
   disponivel disponiveis estoque`
    .split(/\s+/)
    .filter(Boolean),
);

/** Singular aproximado, suficiente para casar "simuladores" com "simulador" e "injeções" com "injeção". */
export function singular(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith("oes") || w.endsWith("aes")) return w.slice(0, -3) + "ao";
  if (/(r|z|l)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("is") && w.length > 4) return w.slice(0, -2) + "l";
  if (w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function keywords(message: string): string[] {
  const out: string[] = [];
  for (const raw of normalize(message).split(" ")) {
    if (!raw || STOP.has(raw)) continue;
    const w = singular(raw);
    if (w.length < 2 || STOP.has(w) || out.includes(w)) continue;
    out.push(w);
  }
  return out.slice(0, 6);
}

const has = (t: string, re: RegExp) => re.test(t);

export function reply(message: string, f: AssistantFacts): Reply {
  const t = normalize(message);
  const handoff = (text: string): Reply =>
    f.hasWhatsapp
      ? { text, handoff: true }
      : { text: `${text} Escreva para ${f.email ?? "a nossa equipe"} ou use a página de contato.`, links: [{ href: "/contato", label: "Contato" }] };

  if (!t) return { text: "Como posso ajudar? Escolha um assunto ou escreva o nome de um produto.", chips: STARTER_CHIPS };

  if (has(t, /\b(atendente|atendimento humano|vendedor|vendedora|consultor|whats ?app|zap|ligar|telefone|falar com)\b/))
    return handoff("Claro. Continue a conversa com a nossa equipe pelo WhatsApp; a sua pergunta já vai escrita.");

  if (has(t, /\b(manutenc|consert|repar|assistencia tecnica|quebr|defeito no meu|calibr|revis)/))
    return {
      text: "Fazemos manutenção preventiva e corretiva de simuladores, modelos anatômicos, microscópios e softwares de simulação, inclusive de equipamentos comprados em outro lugar. Conte o equipamento e o problema no formulário e respondemos com diagnóstico e orçamento.",
      links: [{ href: "/manutencao", label: "Solicitar manutenção" }],
    };

  if (has(t, /\b(software|debriefing|acls|atls|bls|pals|simulacao realistica|cenario)/))
    return {
      text: "Trabalhamos com softwares de simulação realística para cenários clínicos, debriefing e treinamento em ACLS e ATLS. Indicamos a configuração certa para o seu centro de simulação.",
      links: [{ href: "/softwares", label: "Ver softwares" }, { href: "/orcamento", label: "Pedir proposta" }],
    };

  if (has(t, /\b(orcamento|cnpj|instituic|faculdade|universidade|escola|hospital|licitac|pregao|empenho|proposta|prefeitura|governo)/))
    return {
      text: "Para instituições, enviamos proposta formal com valores, prazos e condições para CNPJ. Você pode montar a lista no carrinho e transformar em orçamento, ou mandar a sua lista pelo formulário.",
      links: [{ href: "/orcamento", label: "Solicitar orçamento" }],
    };

  if (has(t, /\b(garantia|defeito)/))
    return {
      text: "Os produtos têm garantia contra defeitos de fabricação, em geral de 12 meses a partir da entrega (o prazo de cada item aparece na página do produto).",
      links: [{ href: "/garantia", label: "Política de garantia" }],
    };

  if (has(t, /\b(troca|trocar|devolv|devoluc|arrepend|cancel|reembols|estorno)/))
    return {
      text: "Compras pelo site podem ser canceladas em até 7 dias depois do recebimento, com reembolso. Produto com defeito também é trocado.",
      links: [{ href: "/trocas-e-devolucoes", label: "Trocas e devoluções" }],
    };

  if (has(t, /\b(pix|cartao|boleto|parcel|pagamento|pagar|desconto|juros)/))
    return {
      text: `Aceitamos Pix com ${f.pixDiscountPercent}% de desconto, cartão de crédito em até ${f.maxInstallments}× e boleto. O pagamento é processado pelo Mercado Pago, em ambiente seguro.`,
      links: [{ href: "/faq", label: "Perguntas frequentes" }],
    };

  if (has(t, /\b(nota fiscal|nf|nfe)\b/)) return { text: "Sim, todas as vendas saem com nota fiscal." };

  if (has(t, /\b(meu pedido|rastre|rastreio|codigo de rastreio|chegou|status do pedido|onde esta)/))
    return handoff(
      "O acompanhamento do pedido está no link que enviamos por e-mail depois da compra. O código de rastreio também vai por e-mail quando o pedido é enviado. Se precisar, fale com a equipe.",
    );

  if (has(t, /\b(frete|entrega|entregam|prazo|envio|enviam|correios|transportadora|chega|demora)/))
    return {
      text: "Entregamos em todo o Brasil. O frete e o prazo aparecem na página do produto e no carrinho, assim que você informa o CEP. Produtos sob encomenda têm o prazo de disponibilidade indicado na página.",
      links: [{ href: "/entrega", label: "Entrega e frete" }],
    };

  if (has(t, /\b(endereco|onde fica|horario|contato|email|e mail)\b/))
    return {
      text: `Atendemos pelo site, por e-mail${f.email ? ` (${f.email})` : ""} e pelo WhatsApp, em dias úteis.`,
      links: [{ href: "/contato", label: "Contato" }],
      handoff: f.hasWhatsapp,
    };

  const words = keywords(message);
  if (has(t, /^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa|hello|hi)\b/) && words.length === 0)
    return { text: "Olá! Sou o assistente da Simumed. Posso tirar dúvidas e procurar produtos no catálogo.", chips: STARTER_CHIPS };
  if (has(t, /^(obrigad|valeu|ok|certo|beleza|perfeito)/) && words.length <= 1)
    return { text: "Por nada! Se precisar de mais alguma coisa, é só escrever." };

  if (words.length > 0) return { text: "Procurei no catálogo:", search: words.join(" ") };
  return { text: "Não entendi bem. Escolha um assunto ou escreva o nome do produto que procura.", chips: STARTER_CHIPS };
}
