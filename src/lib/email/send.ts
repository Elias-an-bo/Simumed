import nodemailer from "nodemailer";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export type DeliveryResult = { ok: true } | { ok: false; error: string };

/**
 * Envia e-mail pelo provedor configurado em EMAIL_PROVIDER e devolve o motivo em caso de falha:
 *  - "console" (padrão em desenvolvimento): mostra no terminal
 *  - "resend": API do Resend
 *  - "smtp": qualquer servidor SMTP (ex.: smtp.hostinger.com, porta 465)
 */
export async function deliverEmail(msg: EmailMessage): Promise<DeliveryResult> {
  const provider = process.env.EMAIL_PROVIDER ?? "console";
  const from = process.env.EMAIL_FROM ?? "Simumed <contato@simumed.com.br>";
  try {
    if (provider === "resend") {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, reply_to: msg.replyTo }),
      });
      if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
      return { ok: true };
    }
    if (provider === "smtp") {
      const port = Number(process.env.SMTP_PORT ?? 587);
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
      await transport.sendMail({ from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text, replyTo: msg.replyTo });
      return { ok: true };
    }
    console.info(`[email:console] para=${msg.to} assunto="${msg.subject}"`);
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? `${e.message}${"code" in e && e.code ? ` (${String(e.code)})` : ""}` : String(e);
    return { ok: false, error: error.slice(0, 500) };
  }
}

/** Envia sem nunca lançar erro: falha de e-mail não pode derrubar um pedido. */
export async function sendEmail(msg: EmailMessage): Promise<boolean> {
  const r = await deliverEmail(msg);
  if (!r.ok) console.error("[email] falha ao enviar:", r.error);
  return r.ok;
}

export function storeNotifyAddress(settingsEmail?: string | null): string | null {
  return process.env.STORE_NOTIFY_EMAIL || settingsEmail || null;
}
