// Perfis oficiais da Simumed nas redes sociais. O Instagram pode ser trocado no painel (Configurações).
const INSTAGRAM_PADRAO = "sim_umed";
const YOUTUBE = "https://www.youtube.com/channel/UCGOy_jU5cJj8YQPEMH0efiQ";
const LINKEDIN = "https://www.linkedin.com/in/simumed-solu%C3%A7%C3%A3o-para-o-ensino-avan%C3%A7ado-658157424";

export type SocialLink = { name: "Instagram" | "YouTube" | "LinkedIn"; href: string };

export function socialLinks(instagram: string | null | undefined): SocialLink[] {
  const ig = (instagram ?? "").trim().replace(/^@/, "") || INSTAGRAM_PADRAO;
  return [
    { name: "Instagram", href: `https://www.instagram.com/${ig}` },
    { name: "YouTube", href: YOUTUBE },
    { name: "LinkedIn", href: LINKEDIN },
  ];
}

export function organizationJsonLd(o: { name: string; url: string; instagram: string | null | undefined }) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: o.name,
    url: o.url,
    logo: `${o.url}/logo.png`,
    sameAs: socialLinks(o.instagram).map((l) => l.href),
  };
}
