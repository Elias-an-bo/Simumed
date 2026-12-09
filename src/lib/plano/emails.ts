import { sendEmail } from "@/lib/email/send";
import { button, escapeHtml, layout, p } from "@/lib/email/templates";

export async function sendLoginLink(to: string, name: string, url: string) {
  const html = layout(
    "Seu link de acesso",
    p(`Olá, ${escapeHtml(name)}.`) +
      p("Use o botão abaixo para entrar na área da escola. O link vale por 15 minutos e pode ser usado uma única vez.") +
      button(url, "Entrar na área da escola") +
      p("Se você não pediu este acesso, ignore este e-mail."),
  );
  const text = `Use o link abaixo para entrar na área da escola. Ele vale por 15 minutos e pode ser usado uma única vez.\n\n${url}\n\nSe você não pediu este acesso, ignore este e-mail.`;
  return sendEmail({ to, subject: "Seu link de acesso à área da escola — Simumed", html, text });
}

export async function sendWelcome(to: string, name: string, tierName: string, url: string) {
  const html = layout(
    "Seu Plano de Manutenção está ativo",
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`O Plano de Manutenção ${escapeHtml(tierName)} da sua instituição está ativo. Obrigado por confiar na Simumed.`) +
      p("Use o botão abaixo para entrar na área da escola, cadastrar seus equipamentos e abrir chamados.") +
      button(url, "Entrar na área da escola") +
      p("O link vale por 15 minutos e pode ser usado uma única vez. Depois disso, peça um novo em /area-da-escola/entrar."),
  );
  const text = `Olá, ${name}.\n\nO Plano de Manutenção ${tierName} da sua instituição está ativo.\n\nEntre na área da escola pelo link abaixo (vale por 15 minutos e pode ser usado uma única vez):\n\n${url}\n\nDepois disso, peça um novo link em /area-da-escola/entrar.`;
  return sendEmail({ to, subject: "Seu Plano de Manutenção está ativo — Simumed", html, text });
}

export async function sendPaymentFailed(to: string, name: string, tierName: string, url: string) {
  const html = layout(
    "A cobrança mensal foi recusada",
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`Não conseguimos cobrar a mensalidade do Plano de Manutenção ${escapeHtml(tierName)} no cartão cadastrado. O banco recusou a cobrança.`) +
      p("Para manter o plano em dia, atualize o cartão na área da escola. O Mercado Pago tenta cobrar de novo nos próximos dias.") +
      button(url, "Atualizar o cartão") +
      p("Se você já resolveu isso com o seu banco, pode ignorar este e-mail."),
  );
  const text = `Olá, ${name}.\n\nNão conseguimos cobrar a mensalidade do Plano de Manutenção ${tierName} no cartão cadastrado. O banco recusou a cobrança.\n\nPara manter o plano em dia, atualize o cartão na área da escola: ${url}\n\nO Mercado Pago tenta cobrar de novo nos próximos dias. Se você já resolveu isso com o seu banco, pode ignorar este e-mail.`;
  return sendEmail({ to, subject: "Cobrança do Plano de Manutenção recusada — Simumed", html, text });
}
