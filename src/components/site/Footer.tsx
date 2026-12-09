import Link from "next/link";
import { getCategoryTree } from "@/lib/catalog/queries";
import { formatDocument } from "@/lib/documents";
import { getSettings, whatsappLink } from "@/lib/settings";
import { Logo } from "@/components/Logo";
import { socialLinks, type SocialLink } from "@/lib/social";

function SocialIcon({ name }: { name: SocialLink["name"] }) {
  const common = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "Instagram")
    return (
      <svg {...common}>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    );
  if (name === "YouTube")
    return (
      <svg {...common}>
        <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
        <path d="M10 9.3v5.4l4.6-2.7z" fill="currentColor" stroke="none" />
      </svg>
    );
  return (
    <svg {...common}>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M8 10.5V16M8 7.6v.01M11.5 16v-5.5M11.5 13.2c0-1.6 1-2.7 2.3-2.7s2.2 1 2.2 2.7V16" />
    </svg>
  );
}

export async function Footer() {
  const [tree, s] = await Promise.all([getCategoryTree(), getSettings()]);
  const wa = whatsappLink(s.whatsapp);
  const cols = [
    { title: "Loja", links: tree.map((c) => ({ href: `/categoria/${c.slug}`, label: c.name })) },
    {
      title: "Atendimento",
      links: [
        { href: "/orcamento", label: "Solicitar orçamento" },
        { href: "/manutencao", label: "Manutenção técnica" },
        { href: "/plano-de-manutencao", label: "Plano de manutenção" },
        { href: "/area-da-escola", label: "Área da escola" },
        { href: "/softwares", label: "Softwares de simulação" },
        { href: "/contato", label: "Contato" },
        { href: "/faq", label: "Perguntas frequentes" },
      ],
    },
    {
      title: "Políticas",
      links: [
        { href: "/entrega", label: "Entrega e frete" },
        { href: "/trocas-e-devolucoes", label: "Trocas e devoluções" },
        { href: "/garantia", label: "Garantia" },
        { href: "/privacidade", label: "Privacidade" },
        { href: "/termos", label: "Termos de uso" },
        { href: "/plano-de-manutencao/termos", label: "Termos do plano de manutenção" },
      ],
    },
  ];
  return (
    <footer className="mt-24 bg-ink text-white/75">
      <div className="container-site grid gap-10 py-14 md:grid-cols-[1.3fr_repeat(3,1fr)]">
        <div className="max-w-xs">
          <Logo inverted />
          <p className="mt-4 text-[15px] leading-relaxed">
            Simuladores, modelos anatômicos, microscópios e softwares de simulação para quem forma profissionais de saúde.
          </p>
          <ul className="mt-5 space-y-1.5 text-[15px]">
            {wa && (
              <li>
                <a href={wa} className="hover:text-white" target="_blank" rel="noopener">
                  WhatsApp: {s.whatsapp}
                </a>
              </li>
            )}
            {s.phone && <li>Telefone: {s.phone}</li>}
            {s.email && (
              <li>
                <a href={`mailto:${s.email}`} className="hover:text-white">
                  {s.email}
                </a>
              </li>
            )}
          </ul>
          <ul className="mt-5 flex gap-2.5" aria-label="Simumed nas redes sociais">
            {socialLinks(s.instagram).map((l) => (
              <li key={l.name}>
                <a
                  href={l.href}
                  target="_blank"
                  rel="noopener"
                  aria-label={`Simumed no ${l.name}`}
                  title={l.name}
                  className="grid size-10 place-items-center rounded-lg border border-white/15 text-white/80 transition hover:border-[#46d6c2] hover:text-[#46d6c2]"
                >
                  <SocialIcon name={l.name} />
                </a>
              </li>
            ))}
          </ul>
        </div>
        {cols.map((col) => (
          <div key={col.title}>
            <h2 className="mb-4 font-[family-name:var(--font-sans)] text-[15px] font-semibold text-white">{col.title}</h2>
            <ul className="space-y-2 text-[15px]">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="container-site flex flex-col gap-2 py-6 text-[13px] text-white/60 md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {s.legalName ?? s.companyName}
            {s.cnpj && <> · CNPJ {formatDocument(s.cnpj)}</>}
            {s.address && <> · {s.address}</>}
          </p>
          <p>Pix · Cartão de crédito · Boleto · Pagamento seguro</p>
        </div>
      </div>
    </footer>
  );
}
