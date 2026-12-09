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
