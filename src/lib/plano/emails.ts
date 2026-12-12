import { sendEmail, storeNotifyAddress } from "@/lib/email/send";
import { button, escapeHtml, layout, p, siteUrl } from "@/lib/email/templates";
import { fmtDate, fmtDayMonth } from "@/lib/escola/format";
import { formatBRL } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import type { PendingCounts } from "./pendencias";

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
      p(`O link vale por 15 minutos e pode ser usado uma única vez. Depois disso, peça um novo em ${siteUrl()}/area-da-escola/entrar.`),
  );
  const text = `Olá, ${name}.\n\nO Plano de Manutenção ${tierName} da sua instituição está ativo.\n\nEntre na área da escola pelo link abaixo (vale por 15 minutos e pode ser usado uma única vez):\n\n${url}\n\nDepois disso, peça um novo link em ${siteUrl()}/area-da-escola/entrar.`;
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

export async function sendCancellationConfirmed(to: string, name: string, tierName: string, canceledAt: Date) {
  const day = fmtDate(canceledAt);
  const html = layout(
    "Cancelamento confirmado",
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`O Plano de Manutenção ${escapeHtml(tierName)} da sua instituição foi cancelado em ${day}. Não haverá novas cobranças.`) +
      p("Se foi um engano ou você quiser voltar, é só assinar de novo pelo site."),
  );
  const text = `Olá, ${name}.\n\nO Plano de Manutenção ${tierName} da sua instituição foi cancelado em ${day}. Não haverá novas cobranças.\n\nSe foi um engano ou você quiser voltar, é só assinar de novo pelo site.`;
  return sendEmail({ to, subject: "Cancelamento do Plano de Manutenção confirmado — Simumed", html, text });
}

const ticketUrl = (number: number) => `${siteUrl()}/area-da-escola/chamados/${number}`;

/** E-mail para a escola quando um chamado é aberto. `graceEndsAt` só vem quando o reparo cai na carência. */
export async function sendTicketOpened(to: string, name: string, t: { number: number; title: string; graceEndsAt?: Date | null }) {
  const grace = t.graceEndsAt
    ? p(`Em carência até ${fmtDayMonth(t.graceEndsAt)}: o reparo será orçado à parte, com o desconto do plano.`)
    : "";
  const html = layout(
    `Recebemos o chamado nº ${t.number}`,
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`Recebemos o chamado <strong>${escapeHtml(t.title)}</strong>. Respondemos em até 1 dia útil.`) +
      grace +
      button(ticketUrl(t.number), "Acompanhar o chamado"),
  );
  const text = `Olá, ${name}.\n\nRecebemos o chamado nº ${t.number} (${t.title}). Respondemos em até 1 dia útil.${t.graceEndsAt ? `\n\nEm carência até ${fmtDayMonth(t.graceEndsAt)}: o reparo será orçado à parte, com o desconto do plano.` : ""}\n\nAcompanhe: ${ticketUrl(t.number)}`;
  return sendEmail({ to, subject: `Chamado nº ${t.number} recebido — Simumed`, html, text });
}

/** E-mail para a escola quando a Simumed responde ou muda a situação do chamado (usado pelo painel). */
export async function sendTicketUpdated(to: string, name: string, t: { number: number; title: string; statusLabel?: string; message?: string }) {
  const html = layout(
    `Novidade no chamado nº ${t.number}`,
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`Há uma atualização no chamado <strong>${escapeHtml(t.title)}</strong>${t.statusLabel ? `. Situação: <strong>${escapeHtml(t.statusLabel)}</strong>` : ""}.`) +
      (t.message ? p(escapeHtml(t.message).replace(/\n/g, "<br>")) : "") +
      button(ticketUrl(t.number), "Ver o chamado"),
  );
  const text = `Olá, ${name}.\n\nHá uma atualização no chamado nº ${t.number} (${t.title}).${t.statusLabel ? ` Situação: ${t.statusLabel}.` : ""}${t.message ? `\n\n${t.message}` : ""}\n\nVer o chamado: ${ticketUrl(t.number)}`;
  return sendEmail({ to, subject: `Chamado nº ${t.number}: atualização — Simumed`, html, text });
}

/** E-mail para a escola quando uma revisão preventiva é agendada. */
export async function sendRevisionScheduled(to: string, name: string, t: { number: number; scheduledFor: Date }) {
  const day = fmtDate(t.scheduledFor);
  const html = layout(
    "Revisão preventiva agendada",
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`Agendamos a revisão preventiva dos seus equipamentos para <strong>${day}</strong>. Se a data não servir, responda pelo chamado.`) +
      button(ticketUrl(t.number), "Ver o agendamento"),
  );
  const text = `Olá, ${name}.\n\nAgendamos a revisão preventiva dos seus equipamentos para ${day}. Se a data não servir, responda pelo chamado.\n\nVer o agendamento: ${ticketUrl(t.number)}`;
  return sendEmail({ to, subject: `Revisão preventiva agendada para ${day} — Simumed`, html, text });
}

/** Aviso para a Simumed: chamado novo ou resposta da escola. Nunca lança erro. */
export async function sendTicketMessageToStore(t: { number: number; title: string; institutionName: string; authorName: string; body: string; photos: number; isNew: boolean }) {
  try {
    const notify = storeNotifyAddress((await getSettings()).email);
    if (!notify) return false;
    const what = t.isNew ? "Novo chamado" : "Resposta da escola";
    const html = layout(
      `${what} nº ${t.number}`,
      p(`<strong>${escapeHtml(t.institutionName)}</strong> · ${escapeHtml(t.authorName)}`) +
        p(`Chamado: ${escapeHtml(t.title)}`) +
        (t.body ? p(escapeHtml(t.body.slice(0, 1000)).replace(/\n/g, "<br>")) : "") +
        (t.photos ? p(`${t.photos} foto(s) anexada(s).`) : "") +
        button(`${siteUrl()}/admin/chamados/${t.number}`, "Abrir no painel"),
    );
    return await sendEmail({ to: notify, subject: `[Chamado] ${what} nº ${t.number} — ${t.institutionName}`, html });
  } catch (e) {
    console.error("[chamados] aviso à loja falhou:", e instanceof Error ? e.message : "falha");
    return false;
  }
}

const paymentsUrl = () => `${siteUrl()}/area-da-escola/pagamentos`;

type RenewalInfo = { tierName: string; amountCents: number; dueAt: Date; invoiced: boolean };

/** Parágrafo sobre como pagar: a instituição pública faturada não paga pelo site. */
const lateWarning = (invoiced: boolean) =>
  invoiced ? "Mantenha o pagamento em dia para não perder a cobertura do plano." : "Sem o pagamento, o plano expira pouco depois do vencimento.";

const howToPay = (invoiced: boolean) =>
  invoiced
    ? "A Simumed enviará os documentos de cobrança. Você acompanha a fatura na área da escola."
    : "Você paga pela área da escola com Pix, cartão ou boleto.";

/** E-mail ao dono da instituição: a fatura de renovação do plano foi gerada. */
export async function sendRenewalInvoice(to: string, name: string, r: RenewalInfo) {
  const due = fmtDate(r.dueAt);
  const html = layout(
    "Renovação do seu Plano de Manutenção",
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`O Plano de Manutenção ${escapeHtml(r.tierName)} da sua instituição vence em ${due}. Geramos a fatura de renovação de <strong>${formatBRL(r.amountCents)}</strong>, que cobre os próximos 12 meses.`) +
      p(howToPay(r.invoiced)) +
      button(paymentsUrl(), "Ver a fatura"),
  );
  const text = `Olá, ${name}.\n\nO Plano de Manutenção ${r.tierName} da sua instituição vence em ${due}. Geramos a fatura de renovação de ${formatBRL(r.amountCents)}, que cobre os próximos 12 meses.\n\n${howToPay(r.invoiced)}\n\nVer a fatura: ${paymentsUrl()}`;
  return sendEmail({ to, subject: "Renovação do Plano de Manutenção: fatura disponível — Simumed", html, text });
}

/** E-mail ao dono: lembrete a 7 dias do vencimento, com a fatura de renovação ainda aberta. */
export async function sendRenewalReminder(to: string, name: string, r: RenewalInfo) {
  const due = fmtDate(r.dueAt);
  const html = layout(
    "Seu plano vence em breve",
    p(`Olá, ${escapeHtml(name)}.`) +
      p(`A fatura de renovação de <strong>${formatBRL(r.amountCents)}</strong> do Plano de Manutenção ${escapeHtml(r.tierName)} vence em ${due} e ainda está em aberto. ${lateWarning(r.invoiced)}`) +
      p(howToPay(r.invoiced)) +
      button(paymentsUrl(), "Ver a fatura"),
  );
  const text = `Olá, ${name}.\n\nA fatura de renovação de ${formatBRL(r.amountCents)} do Plano de Manutenção ${r.tierName} vence em ${due} e ainda está em aberto. ${lateWarning(r.invoiced)}\n\n${howToPay(r.invoiced)}\n\nVer a fatura: ${paymentsUrl()}`;
  return sendEmail({ to, subject: "Lembrete: renovação do Plano de Manutenção vence em breve — Simumed", html, text });
}

const PENDING_LABELS: [keyof PendingCounts, string][] = [
  ["ticketsWithoutResponse", "Chamados sem resposta há mais de 1 dia útil"],
  ["revisionsToSchedule", "Revisões preventivas a agendar"],
  ["pastDue", "Assinaturas ou faturas em atraso"],
  ["invoicesWithoutNf", "Faturas pagas sem nota fiscal"],
  ["manualReview", "Revisões manuais pendentes"],
];

export interface RoutineCounts {
  pendingCanceled: number;
  renewalInvoices: number;
  reminders: number;
  expired: number;
}

const RUN_LABELS: [keyof RoutineCounts, string][] = [
  ["renewalInvoices", "Faturas de renovação geradas"],
  ["reminders", "Lembretes de renovação enviados"],
  ["expired", "Planos expirados"],
  ["pendingCanceled", "Cadastros pendentes cancelados (mais de 7 dias)"],
];

/** Resumo diário para a Simumed (endereço de avisos da loja). Nunca lança erro. */
export async function sendRoutineSummary(pending: PendingCounts, run: RoutineCounts) {
  try {
    const notify = storeNotifyAddress((await getSettings()).email);
    if (!notify) return false;
    const row = (label: string, n: number) => `<li>${escapeHtml(label)}: <strong>${n}</strong></li>`;
    const pendingRows = PENDING_LABELS.filter(([k]) => pending[k] > 0);
    const runRows = RUN_LABELS.filter(([k]) => run[k] > 0);
    const html = layout(
      "Resumo diário do Plano de Manutenção",
      (pendingRows.length ? p("<strong>Pendências</strong>") + `<ul>${pendingRows.map(([k, l]) => row(l, pending[k])).join("")}</ul>` : "") +
        (runRows.length ? p("<strong>A rotina de hoje</strong>") + `<ul>${runRows.map(([k, l]) => row(l, run[k])).join("")}</ul>` : "") +
        button(`${siteUrl()}/admin`, "Abrir o painel"),
    );
    const lines = [
      ...pendingRows.map(([k, l]) => `${l}: ${pending[k]}`),
      ...runRows.map(([k, l]) => `${l}: ${run[k]}`),
    ];
    const text = `Resumo diário do Plano de Manutenção\n\n${lines.join("\n")}\n\nAbrir o painel: ${siteUrl()}/admin`;
    return await sendEmail({ to: notify, subject: "Resumo diário do Plano de Manutenção — Simumed", html, text });
  } catch (e) {
    console.error("[rotina] resumo falhou:", e instanceof Error ? e.message : "falha");
    return false;
  }
}
