import { describe, expect, it } from "vitest";
import { buildCsp } from "@/lib/security/csp";

const directive = (csp: string, name: string) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(name + " ")) ?? "";

describe("Content-Security-Policy", () => {
  const csp = buildCsp({ dev: false });

  it("bloqueia plugins, troca de base, envio de formulário para fora e embutir o site em outro", () => {
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
  });

  it("libera o Mercado Pago (SDK, API e campos seguros do cartão) e o ViaCEP", () => {
    expect(directive(csp, "script-src")).toContain("https://sdk.mercadopago.com");
    expect(directive(csp, "connect-src")).toContain("https://api.mercadopago.com");
    expect(directive(csp, "connect-src")).toContain("https://viacep.com.br");
    expect(directive(csp, "frame-src")).toContain("https://*.mercadopago.com");
    expect(directive(csp, "img-src")).toContain("https://*.mlstatic.com");
  });

  it("não permite eval em produção, só em desenvolvimento", () => {
    expect(directive(csp, "script-src")).not.toContain("'unsafe-eval'");
    expect(directive(buildCsp({ dev: true }), "script-src")).toContain("'unsafe-eval'");
  });

  it("não libera nenhum domínio http nem curinga total", () => {
    expect(csp).not.toMatch(/(^|\s)http:/);
    expect(csp).not.toMatch(/(^|\s)\*(\s|;|$)/);
  });
});
