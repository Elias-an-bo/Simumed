import Link from "next/link";
import { ArrowRight, Building2, CreditCard, Move3d, ShieldCheck, Truck } from "lucide-react";
import { Microscope3D } from "@/components/home/Microscope3D";
import { ProductCarousel3D, type ShowcaseItem } from "@/components/home/ProductCarousel3D";
import { VitalMonitor } from "@/components/home/VitalMonitor";
import { ProductGrid } from "@/components/product/ProductCard";
import { getCategoryCovers, getCategoryTree, getFeaturedProducts, getShowcaseProducts } from "@/lib/catalog/queries";
import { categoryIcon } from "@/lib/catalog/icons";
import { sellability } from "@/lib/catalog/sellability";
import { formatBRL } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { organizationJsonLd } from "@/lib/social";

export const revalidate = 3600;

export default async function HomePage() {
  const [tree, featured, settings, covers, showcase] = await Promise.all([
    getCategoryTree(),
    getFeaturedProducts(8),
    getSettings(),
    getCategoryCovers(),
    getShowcaseProducts(12),
  ]);
  const total = tree.reduce((s, c) => s + c.count, 0);
  const vitrine: ShowcaseItem[] = showcase.map((p) => {
    const sell = sellability(p, settings);
    return {
      href: `/produtos/${p.slug}`,
      name: p.name,
      image: p.images[0]?.url ?? null,
      category: p.category.parent?.name ?? p.category.name,
      price: sell.mode === "buy" ? formatBRL(p.priceCents) : null,
      note: sell.mode === "buy" ? (p.availability === "IN_STOCK" ? "Pronta entrega" : "Sob encomenda") : "Sob orçamento",
    };
  });

  const orgLd = organizationJsonLd({ name: settings.companyName, url: process.env.SITE_URL ?? "https://simumed.com.br", instagram: settings.instagram });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(orgLd).replace(/</g, "\\u003c") }} />
      {/* Abertura: microscópio 3D da marca e o monitor de um centro de simulação */}
      <section className="ecg-paper relative overflow-hidden text-white">
        <div className="container-site pt-8 md:pt-12">
          <div className="grid items-center gap-2 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-8">
            <div className="max-w-[700px]">
              <h1 className="type-wide text-[32px] leading-[1.06] text-white sm:text-[44px] lg:text-[48px]">
                Simuladores, modelos anatômicos e microscópios para o ensino em saúde
              </h1>
              <p className="mt-5 max-w-[56ch] text-[17px] leading-relaxed text-white/75 md:text-[19px]">
                Equipamos escolas de enfermagem e medicina, centros de simulação e hospitais em todo o Brasil, com
                garantia de 12 meses e manutenção técnica depois da compra.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/produtos" className="btn btn-primary h-12 px-6 text-base lg:h-14">
                  Ver o catálogo
                </Link>
                <Link href="/orcamento" className="btn h-12 border border-white/35 px-6 text-base text-white hover:bg-white/10 lg:h-14">
                  Pedir orçamento para instituição
                </Link>
              </div>
            </div>
            <div>
              <Microscope3D />
              <p className="hero-hint" aria-hidden="true">
                <Move3d className="size-4" /> Arraste para girar
              </p>
            </div>
          </div>
          <div className="mt-8 pb-6 md:mt-10 md:pb-8">
            <VitalMonitor />
          </div>
        </div>
      </section>

      {/* Vitrine giratória com fotos reais do catálogo */}
      {vitrine.length >= 3 && (
        <section className="showcase-section py-14 md:py-20" aria-labelledby="vitrine-titulo">
          <div className="container-site relative">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 id="vitrine-titulo" className="type-wide text-[30px] text-white sm:text-[40px]">Vitrine Simumed</h2>
                <p className="mt-2 max-w-[52ch] text-white/70">Simuladores, modelos anatômicos e microscópios. Arraste ou use as setas.</p>
              </div>
              <Link href="/produtos" className="font-semibold text-[var(--color-trace-ecg)] underline-offset-4 hover:underline">
                Ver os {total} produtos
              </Link>
            </div>
          </div>
          <div className="relative mt-6 md:mt-8">
            <span className="showcase-word" aria-hidden="true">simumed</span>
            <ProductCarousel3D items={vitrine} />
          </div>
        </section>
      )}

      {/* O essencial para decidir a compra */}
      <section aria-label="Condições de compra" className="border-b border-line bg-white">
        <ul className="container-site grid grid-cols-1 divide-y divide-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
          {[
            { icon: ShieldCheck, title: "Garantia de 12 meses", text: "contra defeitos de fabricação" },
            { icon: Truck, title: "Envio para todo o Brasil", text: "frete calculado no carrinho" },
            { icon: CreditCard, title: `${settings.pixDiscountPercent}% de desconto no Pix`, text: `ou até ${settings.maxInstallments}× no cartão, e boleto` },
            { icon: Building2, title: "Compra com CNPJ", text: "proposta formal para instituições" },
          ].map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-center gap-3 py-4 sm:py-6 lg:px-5 lg:first:pl-0 lg:[&+li]:border-l lg:[&+li]:border-line">
              <Icon className="size-5 shrink-0 text-brand" strokeWidth={1.8} aria-hidden />
              <p className="text-[15px] leading-snug">
                <strong className="font-semibold text-ink">{title}</strong> <span className="text-muted">{text}</span>
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* Índice do catálogo */}
      <section className="container-site py-16 md:py-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="type-wide max-w-[18ch] text-[30px] sm:text-[40px]">Catálogo por área de ensino</h2>
          <Link href="/produtos" className="font-semibold text-brand underline-offset-4 hover:underline">
            Ver os {total} produtos
          </Link>
        </div>
        <ul className="cat-list mt-8 grid gap-x-12 md:mt-12 lg:grid-cols-2">
          {tree.map((c) => {
            const Icon = categoryIcon(c.slug);
            const cover = covers[c.slug];
            return (
              <li key={c.slug}>
                <Link href={`/categoria/${c.slug}`} className="cat-row group">
                  <span className="cat-row-thumb">
                    {cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={cover.url} alt="" loading="lazy" />
                    ) : (
                      <Icon className="size-8 text-brand" strokeWidth={1.4} aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-baseline gap-3">
                      <span className="cat-row-name font-[family-name:var(--font-display)] text-[19px] font-bold text-ink transition-colors md:text-[22px]">
                        {c.name}
                      </span>
                      <span className="type-tall text-[19px] text-muted md:text-[22px]">{c.count}</span>
                    </span>
                    {c.description && <span className="mt-1 line-clamp-2 block text-[15px] text-muted">{c.description}</span>}
                  </span>
                  <ArrowRight className="cat-row-go size-5" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Destaques */}
      {featured.length > 0 && (
        <section className="bg-surface py-16 md:py-24">
          <div className="container-site">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 className="type-wide max-w-[22ch] text-[30px] sm:text-[40px]">Mais procurados por escolas e hospitais</h2>
              <Link href="/produtos" className="font-semibold text-brand underline-offset-4 hover:underline">
                Ver catálogo completo
              </Link>
            </div>
            <div className="mt-8 md:mt-12">
              <ProductGrid products={featured} settings={settings} />
            </div>
          </div>
        </section>
      )}

      {/* Serviços depois da compra */}
      <section className="container-site py-16 md:py-24">
        <h2 className="type-wide max-w-[20ch] text-[30px] sm:text-[40px]">Depois da compra, continuamos com você</h2>
        <div className="mt-10 grid gap-10 md:mt-14 lg:grid-cols-2 lg:gap-0">
          <article className="lg:pr-12">
            <h3 className="text-[24px] font-bold">Softwares de simulação realística</h3>
            <p className="mt-3 max-w-[58ch] text-muted">
              Para montar cenários clínicos, conduzir o debriefing e treinar protocolos de suporte de vida. Ajudamos a
              escolher a configuração certa para o seu centro de simulação.
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {["Cenários clínicos", "Debriefing", "ACLS", "ATLS"].map((t) => (
                <li key={t} className="rounded-full border border-line px-3 py-1 text-sm font-medium text-navy">{t}</li>
              ))}
            </ul>
            <Link href="/softwares" className="btn btn-dark mt-7">Conhecer os softwares</Link>
          </article>
          <article className="border-line lg:border-l lg:pl-12">
            <h3 className="text-[24px] font-bold">Manutenção técnica</h3>
            <p className="mt-3 max-w-[58ch] text-muted">
              Manutenção preventiva e corretiva, com diagnóstico, orçamento antes do reparo e acompanhamento até a
              devolução do equipamento funcionando.
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {["Simuladores", "Modelos anatômicos", "Microscópios", "Softwares"].map((t) => (
                <li key={t} className="rounded-full border border-line px-3 py-1 text-sm font-medium text-navy">{t}</li>
              ))}
            </ul>
            <Link href="/manutencao" className="btn btn-primary mt-7">Solicitar manutenção</Link>
          </article>
        </div>
      </section>

      {/* Compras institucionais: é uma sequência real, por isso numerada */}
      <section className="bg-ink py-16 text-white md:py-24">
        <div className="container-site grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-center">
          <div>
            <h2 className="type-wide text-[30px] text-white sm:text-[40px]">Montando ou ampliando um laboratório?</h2>
            <p className="mt-4 max-w-[52ch] text-[17px] text-white/70">
              Monte a lista no carrinho e transforme em orçamento, ou mande a sua lista. Respondemos com valores, prazos
              de entrega e condições de pagamento para CNPJ.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/orcamento" className="btn btn-primary h-12 px-6">Solicitar orçamento</Link>
              <Link href="/contato" className="btn h-12 border border-white/30 px-6 text-white hover:bg-white/10">Falar com a equipe</Link>
            </div>
          </div>
          <ol className="relative grid gap-8 pl-14 before:absolute before:bottom-6 before:left-[19px] before:top-6 before:w-px before:bg-white/15">
            {[
              { title: "Envie a lista", text: "Pelo carrinho, pelo formulário ou pelo WhatsApp." },
              { title: "Receba a proposta", text: "Valores, prazos e condições por escrito, com os dados da sua instituição." },
              { title: "Aprove e receba", text: "Acompanhamos o pedido até a entrega e seguimos disponíveis no pós-venda." },
            ].map((s, i) => (
              <li key={s.title} className="relative">
                <span className="type-tall absolute -left-14 top-0 flex size-10 items-center justify-center rounded-full border border-[var(--color-trace-ecg)] bg-ink text-[20px] text-[var(--color-trace-ecg)]">
                  {i + 1}
                </span>
                <h3 className="text-[19px] font-bold text-white">{s.title}</h3>
                <p className="mt-1 text-[15px] text-white/70">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}
