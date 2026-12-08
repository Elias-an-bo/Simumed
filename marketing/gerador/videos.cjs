// Monta e grava os vídeos verticais a partir do reel-tpl.html. Uso: node videos.cjs [nome] [segundos-de-prévia,...]
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

const DIR = __dirname;
const catalog = JSON.parse(fs.readFileSync("/home/user/Simumed/data/catalogo.json", "utf8"));
const order = (sku) => {
  const p = catalog.find((x) => x.sku === sku);
  if (!p) throw new Error(`sku inexistente ${sku}`);
  if (!fs.existsSync(`/home/user/Simumed/public/fotos/${sku}/1.webp`)) throw new Error(`sem foto ${sku}`);
  return p.availability !== "IN_STOCK";
};
const END = "Monte o laboratório<br>da sua instituição";
const VIDEOS = {
  "v-microscopios": {
    intro: "3d", eyebrow: "Microscopia", title: "Do 7X ao 2.000X:<br>um microscópio para cada aula",
    pills: ["Biológicos", "Estereoscópios", "Câmeras", "Lâminas"],
    eyebrow2: "Pronta entrega", title2: "Microscopia para escolas<br>e faculdades", end: END,
    products: [
      ["SM-0273", "Biológico", "Microscópio binocular com dupla iluminação, 40X a 1.000X"],
      ["SM-0274", "Biológico trinocular", "Microscópio trinocular LED, 40X a 2.000X, com saída para câmera"],
      ["SM-0278", "Estereoscópio", "Estereoscópio binocular com zoom, 7X a 90X"],
      ["SM-0280", "Acessório", "Câmera ocular digital para projetar a imagem"],
      ["SM-0299", "Lâminas", "Kit com 50 lâminas preparadas para o ensino médio"],
    ],
  },
  "v-anatomia": {
    intro: "collage", eyebrow: "Modelos anatômicos", title: "Anatomia que dá<br>para pegar na mão",
    pills: ["Esqueletos", "Músculos", "Órgãos", "Sistemas"],
    eyebrow2: "Modelos anatômicos", title2: "Para a aula de anatomia<br>render de verdade", end: END,
    products: [
      ["SM-0074", "Esqueletos", "Esqueleto humano de 1,70 m com suporte e rodas"],
      ["SM-0131", "Músculos", "Figura muscular de 1,70 m em 22 partes"],
      ["SM-0172", "Órgãos", "Coração em 5 partes"],
      ["SM-0209", "Sistemas", "Sistema respiratório em 8 partes"],
      ["SM-0165", "Órgãos dos sentidos", "Olho ampliado em 8 partes"],
    ],
  },
  "v-enfermagem": {
    intro: "collage", eyebrow: "Laboratório de enfermagem", title: "Seu laboratório<br>tem estes 5?",
    pills: ["Cuidados", "RCP", "Injeção", "Parto", "Sutura"],
    eyebrow2: "Simuladores de enfermagem", title2: "Treino antes do<br>primeiro paciente", end: END,
    products: [
      ["SM-0002", "Cuidados", "Manequim de enfermagem com trauma e feridas"],
      ["SM-0015", "RCP", "Simulador de RCP eletrônico bebê"],
      ["SM-0027", "Injeção", "Simulador de injeção IM no glúteo, eletrônico"],
      ["SM-0031", "Obstetrícia", "Simulador de parto clássico"],
      ["SM-0042", "Sutura", "Kit para treino de sutura com pele e acessórios"],
    ],
  },
};

(async () => {
  const only = process.argv[2];
  const preview = process.argv[3] ? process.argv[3].split(",").map(Number) : null;
  const tpl = fs.readFileSync(path.join(DIR, "reel-tpl.html"), "utf8");
  const b = await chromium.launch({ args: ["--allow-file-access-from-files", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
  for (const [name, v] of Object.entries(VIDEOS)) {
    if (only && only !== name) continue;
    const cfg = { ...v, products: v.products.map(([img, cat, nm]) => ({ img, cat, name: nm, order: order(img) })) };
    const html = path.join(DIR, `${name}.html`);
    fs.writeFileSync(html, tpl.replace("/*CONFIG*/", JSON.stringify(cfg)));
    const frames = path.join(DIR, `frames-${name}`);
    fs.rmSync(frames, { recursive: true, force: true });
    fs.mkdirSync(frames);
    const page = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto("file://" + html);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
    await page.waitForTimeout(400);
    const FPS = 30;
    const dur = await page.evaluate(() => window.__duration);
    const total = Math.round(dur * FPS);
    const want = preview ? new Set(preview.map((s) => Math.round(s * FPS))) : null;
    let k = 0;
    for (let f = 0; f < total; f++) {
      await page.evaluate(([f, fps]) => { window.__advance(1000 / fps); window.__render(f / fps); }, [f, FPS]);
      if (want && !want.has(f)) continue;
      await page.screenshot({ path: path.join(frames, `f${String(want ? k++ : f).padStart(4, "0")}.jpg`), type: "jpeg", quality: 94 });
    }
    await page.close();
    if (errs.length) console.log(name, "ERROS:", errs.slice(0, 3));
    if (!preview) {
      const mp4 = path.join(DIR, `${name}.mp4`);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "30", "-i", path.join(frames, "f%04d.jpg"), "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest",
        "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "slow", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", mp4]);
      console.log(name, `${dur.toFixed(1)}s`, (fs.statSync(mp4).size / 1e6).toFixed(1) + " MB");
    } else console.log(name, "prévia", dur.toFixed(1) + "s");
  }
  await b.close();
})().catch((e) => { console.error("ERRO:", e.message); process.exit(1); });
