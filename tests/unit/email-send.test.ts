import { afterEach, describe, expect, it, vi } from "vitest";
import { deliverEmail } from "@/lib/email/send";

describe("deliverEmail", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("no modo console sempre entrega", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "console");
    expect(await deliverEmail({ to: "a@b.com", subject: "x", html: "<p>x</p>" })).toEqual({ ok: true });
  });

  it("devolve o motivo quando o servidor SMTP falha", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_HOST", "127.0.0.1");
    vi.stubEnv("SMTP_PORT", "1");
    const r = await deliverEmail({ to: "a@b.com", subject: "x", html: "<p>x</p>" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/ECONNREFUSED|connect/i);
  });
});
