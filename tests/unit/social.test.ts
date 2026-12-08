import { describe, expect, it } from "vitest";
import { organizationJsonLd, socialLinks } from "@/lib/social";

describe("redes sociais", () => {
  it("lista Instagram, YouTube e LinkedIn com URLs completas", () => {
    const links = socialLinks("sim_umed");
    expect(links.map((l) => l.name)).toEqual(["Instagram", "YouTube", "LinkedIn"]);
    expect(links[0].href).toBe("https://www.instagram.com/sim_umed");
    for (const l of links) expect(l.href).toMatch(/^https:\/\//);
  });

  it("aceita o usuário do Instagram com @ e usa o padrão quando vazio", () => {
    expect(socialLinks("@outro")[0].href).toBe("https://www.instagram.com/outro");
    expect(socialLinks(null)[0].href).toBe("https://www.instagram.com/sim_umed");
  });

  it("gera o Organization do schema.org com sameAs apontando para os perfis", () => {
    const ld = organizationJsonLd({ name: "Simumed", url: "https://simumed.com.br", instagram: "sim_umed" });
    expect(ld["@type"]).toBe("Organization");
    expect(ld.url).toBe("https://simumed.com.br");
    expect(ld.sameAs).toEqual(socialLinks("sim_umed").map((l) => l.href));
  });
});
