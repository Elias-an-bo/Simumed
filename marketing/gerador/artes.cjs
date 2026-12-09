// Gera as artes das redes sociais (carrosséis, posts e kit de perfil) a partir das specs abaixo. Uso: node artes.cjs [filtro-de-nome]
// Uso: node gen.cjs [filtro]   (filtro = prefixo do nome para renderizar só parte)
const fs = require("fs");
const path = require("path");
const req = require("module").createRequire("/home/user/Simumed/package.json");
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
const L = req("lucide-react");
const { chromium } = require("playwright");

const DIR = __dirname;
const OUT = path.join(DIR, "out");
const HTML = path.join(DIR, "html");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(HTML, { recursive: true });

const catalog = JSON.parse(fs.readFileSync("/home/user/Simumed/data/catalogo.json", "utf8"));
const bySku = Object.fromEntries(catalog.map((p) => [p.sku, p]));
const FOTO = (sku) => {
  if (!fs.existsSync(`/home/user/Simumed/public/fotos/${sku}/1.webp`)) throw new Error(`sem foto: ${sku}`);
  return `file:///home/user/Simumed/public/fotos/${sku}/1.webp`;
};
const chip = (sku) => {
  const a = bySku[sku].availability;
  return a === "IN_STOCK" ? `<span class="chip">Pronta entrega</span>` : `<span class="chip order">Sob encomenda</span>`;
};
const icon = (name, size = 96, sw = 1.6) => {
  if (!L[name]) throw new Error(`ícone inexistente: ${name}`);
  return renderToStaticMarkup(React.createElement(L[name], { size, strokeWidth: sw, "aria-hidden": true }));
};
const MARK = (bg, stroke = "#12a396") =>
  `<svg viewBox="0 0 34 34"><rect width="34" height="34" rx="9" fill="${bg}"/><path d="M6 18h6l2.5-6 4 11 3-7.5L23 18h5" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const LOGO = (ink) => `<div class="logo">${MARK(ink ? "#fff" : "#0a1a2f")}<span>simu<span class="med">med</span></span></div>`;
const MINI = (ink) => `<div class="mini">${MARK(ink ? "#fff" : "#0a1a2f")}<span>simu<span class="med">med</span></span></div>`;
const foot = (ink, i, n) => `<div class="sfoot">${MINI(ink)}<span class="count">${i}/${n}</span></div>`;
const page = (cls, inner, extraCss = "", w = 1080, h = 1350) =>
  `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../kit.css"><style>:root{--w:${w}px;--h:${h}px}${extraCss}</style></head><body class="${cls}">${inner}</body></html>`;

// ---------- modelos de slide ----------
const cover = (s, n) =>
  page(
    "ink",
    `<div class="pad">${LOGO(true)}
      <p class="eyebrow" style="margin-top:60px">${s.eyebrow}</p>
      <h1 style="font-size:${s.size || 92}px;margin-top:18px">${s.title}</h1>
      <p class="lead">${s.sub}</p>
      <div class="collage n${s.photos.length}">${s.photos.map((k) => `<div class="tile"><img src="${FOTO(k)}"></div>`).join("")}</div>
      <div class="sfoot"><span class="count">1/${n}</span><span class="swipe">Arraste para o lado ${icon("ArrowRight", 34, 2.2)}</span></div>
    </div>`,
  );
const product = (s, i, n) =>
  page(
    "light",
    `<div class="pad">
      <div class="top"><span class="num">${s.num}</span><span class="eyebrow">${s.eyebrow}</span></div>
      <div class="tile" style="height:${s.photoH || 610}px;margin-top:36px;flex:none"><img src="${FOTO(s.sku)}"></div>
      <h2 style="margin-top:44px;font-size:${s.size || 62}px">${s.title}</h2>
      <p class="body">${s.text}</p>
      ${s.tag ? `<span class="chip">${s.tag}</span>` : chip(s.sku)}
      ${foot(false, i, n)}
    </div>`,
  );
const tip = (s, i, n) =>
  page(
    "light",
    `<div class="water">${icon(s.icon, 620, 1.1)}</div>
    <div class="pad"><div style="display:flex;justify-content:space-between;align-items:flex-start">
      <span class="bignum">${s.num}</span><div class="tipicon" style="position:static">${icon(s.icon, 112, 1.5)}</div></div>
      <div style="margin:auto 0">
      <h2 style="font-size:92px;max-width:900px">${s.title}</h2>
      <p class="body" style="font-size:46px;margin-top:36px;line-height:1.42">${s.text}</p></div>
      ${foot(false, i, n)}
    </div>`,
    `.water{position:absolute;right:-120px;bottom:-110px;color:#0b7a72;opacity:.06}`,
  );
const cta = (s, i, n) =>
  page(
    "ink",
    `<div class="pad">${LOGO(true)}
      <h1 style="font-size:${s.size || 84}px;margin-top:80px">${s.title}</h1>
      <p class="lead">${s.text}</p>
      <ul class="list">${s.bullets.map((b) => `<li>${icon("CircleCheck", 44, 2)}${b}</li>`).join("")}</ul>
      <div style="margin-top:auto"><p class="small" style="font-size:28px;color:rgb(255 255 255 / 70%)">${s.urlLabel || "Acesse"}</p>
      <div class="url" style="margin-top:6px">${s.url}</div></div>
      <div class="sfoot"><span class="count">${i}/${n}</span><span class="swipe">Salve e compartilhe ${icon("Bookmark", 32, 2.2)}</span></div>
    </div>`,
  );
const carousel = (name, slides) =>
  slides.map((s, idx) => {
    const n = slides.length, i = idx + 1;
    const html = s.type === "cover" ? cover(s, n) : s.type === "product" ? product(s, i, n) : s.type === "tip" ? tip(s, i, n) : cta(s, i, n);
    return { name: `${name}-${String(i).padStart(2, "0")}`, html, w: 1080, h: 1350, fmt: "jpeg" };
  });

const ORCAMENTO = ["Proposta formal com CNPJ", "5% de desconto no Pix", "Garantia de 12 meses"];

// ---------- C1: essenciais do laboratório de enfermagem ----------
const C1 = carousel("c1-enfermagem", [
  { type: "cover", eyebrow: "Laboratório de enfermagem", title: "5 equipamentos que não podem faltar", sub: "Do banho no leito à primeira punção venosa: por onde começar a montar o laboratório.", photos: ["SM-0001", "SM-0023", "SM-0012"] },
  { type: "product", num: 1, eyebrow: "A base do laboratório", sku: "SM-0001", title: "Manequim de cuidados de enfermagem", text: "Banho no leito, mudança de decúbito, sondagens, curativos e administração de medicamentos em um só simulador." },
  { type: "product", num: 2, eyebrow: "Punção e injeção", sku: "SM-0023", title: "Braço para treino de injeção", text: "Punção venosa e aplicações IV, IM e SC repetidas quantas vezes for preciso, antes do primeiro paciente." },
  { type: "product", num: 3, eyebrow: "Suporte básico de vida", sku: "SM-0012", title: "Simulador de RCP com display", text: "Com o display eletrônico de feedback, o aluno vê se a compressão e a ventilação estão corretas e corrige na hora." },
  { type: "product", num: 4, eyebrow: "Lesão por pressão", sku: "SM-0038", title: "Simulador de úlcera por pressão", text: "Mostra a evolução da lesão para treinar a avaliação dos estágios e a escolha do curativo." },
  { type: "product", num: 5, eyebrow: "Feridas e trauma", sku: "SM-0008", title: "Kit trauma e feridas em 16 peças", text: "Peças de feridas para aplicar sobre o manequim e treinar curativos e o atendimento ao trauma." },
  { type: "cta", title: "Monte a lista do seu laboratório", text: "Escolha no site ou mande a sua lista. A proposta sai com prazo de entrega e condições de pagamento.", bullets: ORCAMENTO, urlLabel: "Peça o orçamento", url: "simumed.com.br/orcamento" },
]);

// ---------- C2: cuidados com manequins e simuladores ----------
const C2 = carousel("c2-conservacao", [
  { type: "cover", eyebrow: "Manutenção", title: "6 cuidados que fazem o simulador durar mais", size: 88, sub: "Salve este post e mande para quem cuida do laboratório.", photos: ["SM-0001", "SM-0023"] },
  { type: "tip", num: "01", icon: "Sparkles", title: "Limpe depois de cada aula", text: "Pano úmido com sabão neutro. Evite solventes e produtos abrasivos: eles ressecam e racham a pele do simulador." },
  { type: "tip", num: "02", icon: "PenOff", title: "Nada de caneta perto da pele", text: "Tinta de caneta e de papel impresso mancha o vinil de forma permanente. Para marcar, use fita, nunca a pele." },
  { type: "tip", num: "03", icon: "Droplets", title: "Drene os fluidos e deixe secar", text: "Depois de treinos de injeção e sondagem, esvazie os reservatórios e seque antes de guardar. Evita mofo e entupimento." },
  { type: "tip", num: "04", icon: "Sun", title: "Guarde longe do sol e do calor", text: "Luz direta e calor desbotam e ressecam. Guarde coberto, de preferência na embalagem original." },
  { type: "tip", num: "05", icon: "HeartPulse", title: "Manequim de RCP sem batom", text: "Maquiagem mancha o rosto do manequim. Use vias aéreas e protetores de face descartáveis e troque conforme o uso." },
  { type: "tip", num: "06", icon: "ClipboardCheck", title: "Revise antes de cada semestre", text: "Confira baterias, peças e conexões. Troque peles e veias gastas antes que comecem a vazar." },
  { type: "cta", title: "Simulador já com problema?", text: "Fazemos diagnóstico e orçamento antes do reparo, inclusive de equipamentos comprados de outros fornecedores.", bullets: ["Simuladores e manequins", "Modelos anatômicos", "Microscópios"], urlLabel: "Peça o diagnóstico", url: "simumed.com.br/manutencao" },
]);

// ---------- C3: qual microscópio ----------
const C3 = carousel("c3-microscopios", [
  { type: "cover", eyebrow: "Microscopia", title: "Qual microscópio o seu laboratório precisa?", size: 86, sub: "Biológico, estereoscópio, binocular ou trinocular: a diferença em 4 telas.", photos: ["SM-0273", "SM-0278"] },
  { type: "product", num: 1, eyebrow: "Para lâminas", sku: "SM-0273", title: "Microscópio biológico", text: "Células, tecidos, sangue e microrganismos. A luz atravessa a amostra, com aumentos de 40X a 1.000X ou mais.", tag: "Citologia, histologia e microbiologia" },
  { type: "product", num: 2, eyebrow: "Para objetos inteiros", sku: "SM-0278", title: "Estereoscópio (lupa)", text: "Insetos, folhas, sementes e peças de dissecção. Imagem em 3D, com aumentos menores, de cerca de 7X a 90X.", tag: "Zoologia, botânica e dissecção" },
  { type: "product", num: 3, eyebrow: "Binocular ou trinocular?", sku: "SM-0274", title: "A terceira saída é para a câmera", text: "O binocular tem duas oculares e cansa menos a vista. O trinocular tem uma saída extra para câmera e projeta a imagem para a turma.", tag: "Combina com câmera ocular digital" },
  { type: "product", num: 4, eyebrow: "Para começar no mesmo dia", sku: "SM-0299", title: "Lâminas preparadas", text: "Kits de lâminas prontas para a aula: ensino fundamental e médio, embriologia, patologia e histologia." },
  { type: "cta", title: "Microscópios à pronta entrega", text: "Biológicos, estereoscópios, câmeras, oculares, objetivas e lâminas para escolas, faculdades e laboratórios.", bullets: ORCAMENTO, urlLabel: "Veja todos os microscópios em", url: "simumed.com.br" },
]);

// ---------- posts únicos ----------
const single = (name, cls, inner, css = "") => ({ name, html: page(cls, inner, css), w: 1080, h: 1350, fmt: "jpeg" });
const S1 = single(
  "s1-planejamento-2027",
  "ink",
  `<div class="pad">${LOGO(true)}
    <p class="eyebrow" style="margin-top:60px">Para escolas e faculdades</p>
    <h1 style="font-size:96px;margin-top:18px">Planejando o laboratório de 2027?</h1>
    <p class="lead">Monte a lista agora e receba a proposta formal com CNPJ, prazo de entrega e condições de pagamento.</p>
    <div class="collage n3" style="max-height:400px">${["SM-0001", "SM-0131", "SM-0274"].map((k) => `<div class="tile"><img src="${FOTO(k)}"></div>`).join("")}</div>
    <div class="sfoot"><span class="small" style="font-size:28px;color:rgb(255 255 255 / 75%)">Simuladores · Anatomia · Microscópios</span><span class="url" style="font-size:46px">simumed.com.br</span></div>
  </div>`,
);
const S2 = single(
  "s2-boas-festas",
  "ink",
  `<svg style="position:absolute;left:0;top:470px;width:1080px;height:160px" viewBox="0 -130 1080 190" preserveAspectRatio="none"><path d="M-10,0 L300,0 L315,-14 L330,0 L345,0 L355,18 L368,-120 L381,40 L392,0 L430,0 L455,-26 L480,0 L600,0 L615,-14 L630,0 L645,0 L655,18 L668,-120 L681,40 L692,0 L730,0 L755,-26 L780,0 L1090,0" fill="none" stroke="#46d6c2" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/></svg>
  <div class="pad" style="align-items:center;text-align:center">${LOGO(true)}
    <h1 style="font-size:120px;margin-top:150px">Boas festas</h1>
    <p class="lead" style="font-size:44px;margin-top:300px;max-width:860px;color:#fff">Que 2027 venha com muitas aulas práticas.</p>
    <p class="lead" style="max-width:820px">Obrigado aos professores, coordenadores e técnicos que formam os profissionais de saúde todos os dias.</p>
    <div class="sfoot" style="width:100%;justify-content:center"><span class="url" style="font-size:44px">simumed.com.br</span></div>
  </div>`,
);
const S3 = single(
  "s3-qual-voce-usou",
  "light",
  `<div class="pad">${LOGO(false)}
    <h1 style="font-size:84px;margin-top:48px">Qual destes você usou na sua formação?</h1>
    <p class="lead" style="margin-top:18px">Responda com o número nos comentários.</p>
    <div class="grid4">${[
      ["SM-0074", "Esqueleto humano"],
      ["SM-0023", "Braço de injeção"],
      ["SM-0273", "Microscópio"],
      ["SM-0015", "RCP bebê"],
    ]
      .map(([k, l], i) => `<div class="tile g"><span class="num gn">${i + 1}</span><img src="${FOTO(k)}"><b>${l}</b></div>`)
      .join("")}</div>
    <div class="sfoot">${MINI(false)}<span class="count">@sim_umed</span></div>
  </div>`,
  `.grid4{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:40px;flex:1;min-height:0}
   .tile.g img{height:calc(100% - 64px)}
   .tile.g b{position:absolute;left:0;right:0;bottom:0;height:64px;display:grid;place-items:center;font-family:"Archivo";font-weight:700;font-size:28px;border-top:1px solid #e2e8f0;background:#fff}
   .gn{position:absolute;left:18px;top:18px;z-index:2;width:64px;height:64px;font-size:34px}`,
);
const S4 = single(
  "s4-volta-as-aulas",
  "light",
  `<div class="pad">${LOGO(false)}
    <p class="eyebrow" style="margin-top:60px">Volta às aulas</p>
    <h1 style="font-size:88px;margin-top:18px">Fevereiro está chegando. O laboratório está pronto?</h1>
    <p class="lead">Peça o orçamento agora: muitos itens à pronta entrega e proposta formal com CNPJ para a instituição.</p>
    <div class="collage n3" style="max-height:360px;margin-top:44px">${["SM-0002", "SM-0172", "SM-0273"].map((k) => `<div class="tile"><img src="${FOTO(k)}"></div>`).join("")}</div>
    <div class="sfoot"><span class="small" style="font-size:28px;color:#475569">Simuladores · Anatomia · Microscópios</span><span class="url" style="font-size:44px">simumed.com.br</span></div>
  </div>`,
);

// ---------- kit de perfil ----------
const kit = [];
kit.push({
  name: "perfil-foto",
  w: 1080, h: 1080, fmt: "png",
  html: page("ink", `<div style="position:absolute;inset:0;display:grid;place-items:center"><div style="width:620px;height:620px">${MARK("#fff")}</div></div>`, `.ink svg{width:100%;height:100%}`, 1080, 1080),
});
kit.push({
  name: "youtube-capa",
  w: 2560, h: 1440, fmt: "png",
  html: page(
    "ink",
    `<svg style="position:absolute;left:0;top:610px;width:2560px;height:220px;opacity:.6" viewBox="0 -130 2560 190" preserveAspectRatio="none"><path d="M-10,0 L180,0 L195,-14 L210,0 L225,0 L235,18 L248,-120 L261,40 L272,0 L310,0 L335,-26 L360,0 L470,0" fill="none" stroke="#46d6c2" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/><path d="M2090,0 L2200,0 L2215,-14 L2230,0 L2245,0 L2255,18 L2268,-120 L2281,40 L2292,0 L2330,0 L2355,-26 L2380,0 L2570,0" fill="none" stroke="#46d6c2" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></svg>
     <div style="position:absolute;left:507px;top:508px;width:1546px;height:423px;display:flex;align-items:center;justify-content:space-between;gap:60px">
       <div>${LOGO(true)}<h1 style="font-size:60px;margin-top:26px;max-width:1010px">Simuladores, modelos anatômicos e microscópios para o ensino em saúde</h1></div>
       <div style="text-align:right;flex:none"><p class="eyebrow">Loja e orçamento</p><div class="url" style="font-size:58px;margin-top:10px">simumed.com.br</div></div>
     </div>`,
    `.logo{font-size:64px}.logo svg{width:80px;height:80px}`,
    2560, 1440,
  ),
});
kit.push({
  name: "linkedin-capa",
  w: 1584, h: 396, fmt: "png",
  html: page(
    "ink",
    `<div style="position:absolute;left:520px;right:70px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;align-items:flex-end;text-align:right">
       <p class="eyebrow" style="font-size:20px">Ensino em saúde</p>
       <h1 style="font-size:44px;margin-top:12px">Simuladores, modelos anatômicos e microscópios</h1>
       <p style="font-size:24px;margin-top:14px;color:rgb(255 255 255 / 78%)">Proposta com CNPJ para instituições · Manutenção de simuladores</p>
       <div class="url" style="font-size:40px;margin-top:14px">simumed.com.br</div>
     </div>`,
    "",
    1584, 396,
  ),
});
for (const [nome, ic] of [["produtos", "Microscope"], ["manutencao", "Wrench"], ["orcamento", "ClipboardList"], ["videos", "Play"], ["dicas", "Lightbulb"]]) {
  kit.push({
    name: `destaque-${nome}`,
    w: 1080, h: 1920, fmt: "png",
    html: page("ink", `<div style="position:absolute;left:290px;top:710px;width:500px;height:500px;border-radius:50%;border:6px solid #46d6c2;display:grid;place-items:center;color:#46d6c2">${icon(ic, 250, 1.6)}</div>`, "", 1080, 1920),
  });
}

const S5 = single(
  "s5-plano-manutencao",
  "ink",
  `<div class="pad">${LOGO(true)}
    <p class="eyebrow" style="margin-top:56px">Novo · Plano de Manutenção</p>
    <h1 style="font-size:90px;margin-top:16px">O laboratório funcionando o ano inteiro</h1>
    <ul class="list" style="margin-top:36px;gap:16px">${["2 revisões preventivas por ano", "Mão de obra dos reparos inclusa", "Peças com até 20% de desconto"].map((b) => `<li>${icon("CircleCheck", 44, 2)}${b}</li>`).join("")}</ul>
    <div class="row3">${["SM-0015", "SM-0001", "SM-0273"].map((k) => `<div class="tile"><img src="${FOTO(k)}"></div>`).join("")}</div>
    <div class="offer"><b>A partir de R$ 390/mês</b><span>Contratando até 19/12, a 1ª revisão fica reservada para janeiro</span></div>
    <div class="sfoot"><span class="small" style="font-size:28px;color:rgb(255 255 255 / 75%)">WhatsApp (11) 97528-1770</span><span class="url" style="font-size:44px">simumed.com.br</span></div>
  </div>`,
  `.row3{display:grid;grid-template-columns:repeat(3,1fr);gap:22px;height:290px;margin-top:40px}
   .row3 .tile img{padding:14px}
   .offer{margin-top:34px;display:flex;flex-direction:column;gap:6px;background:rgb(70 214 194 / 14%);border:2px solid rgb(70 214 194 / 45%);border-radius:24px;padding:22px 28px}
   .offer b{font-family:"Archivo";font-stretch:110%;font-weight:760;font-size:46px;color:#fff}
   .offer span{font-size:28px;color:rgb(255 255 255 / 82%)}`,
);

const ALL = [...kit, ...C1, ...C2, ...C3, S1, S2, S3, S4, S5];

(async () => {
  const filtro = process.argv[2] || "";
  const items = ALL.filter((x) => x.name.startsWith(filtro));
  const b = await chromium.launch({ args: ["--allow-file-access-from-files"] });
  const ctx = await b.newContext({ deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  for (const it of items) {
    const f = path.join(HTML, `${it.name}.html`);
    fs.writeFileSync(f, it.html);
    await p.setViewportSize({ width: it.w, height: it.h });
    await p.goto("file://" + f);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 10000 });
    // texto que vaza da arte é erro: confere se algo passa da borda
    const over = await p.evaluate(() => {
      const W = innerWidth, H = innerHeight, bad = [];
      for (const el of document.querySelectorAll(".pad *")) {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > W - 40 || r.bottom > H - 30)) bad.push(el.tagName + "." + el.className + " " + Math.round(r.bottom));
      }
      return bad.slice(0, 3);
    });
    const out = path.join(OUT, `${it.name}.${it.fmt === "png" ? "png" : "jpg"}`);
    await p.screenshot({ path: out, type: it.fmt, ...(it.fmt === "jpeg" ? { quality: 92 } : {}) });
    console.log(it.name, over.length ? "VAZA: " + over.join(" | ") : "ok");
  }
  await b.close();
})().catch((e) => { console.error("ERRO:", e.message); process.exit(1); });
