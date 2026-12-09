// Gera os PDFs do material de vendas. Uso: node render.cjs <arquivo.html> [...]
// Campos {{CHAVE}} são preenchidos com data/private/empresa.json (fora do git: o repositório é público).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

const dadosPath = path.resolve(__dirname, "../../data/private/empresa.json");
const dados = fs.existsSync(dadosPath) ? JSON.parse(fs.readFileSync(dadosPath, "utf8")) : {};

(async () => {
  const b = await chromium.launch({ args: ["--allow-file-access-from-files"] });
  const p = await b.newPage();
  for (const f of process.argv.slice(2)) {
    const src = path.resolve(f);
    let html = fs.readFileSync(src, "utf8");
    const faltando = new Set();
    html = html.replace(/\{\{([A-Z_]+)\}\}/g, (_, k) => (k in dados ? dados[k] : (faltando.add(k), `{{${k}}}`)));
    if (faltando.size) throw new Error(`faltam em data/private/empresa.json: ${[...faltando].join(", ")}`);
    const tmp = path.join(os.tmpdir(), `render-${process.pid}-${path.basename(src)}`);
    fs.writeFileSync(tmp, html);
    await p.goto("file://" + tmp);
    await p.evaluate(() => document.fonts.ready);
    const out = src.replace(/\.html$/, ".pdf");
    await p.pdf({ path: out, format: "A4", printBackground: true, preferCSSPageSize: true });
    // páginas de altura fixa (.page) não podem transbordar
    const over = await p.evaluate(() => [...document.querySelectorAll(".page")].map((pg, i) => (pg.scrollHeight > pg.clientHeight + 1 ? i + 1 : 0)).filter(Boolean));
    fs.unlinkSync(tmp);
    console.log(path.basename(out), over.length ? "TRANSBORDA na página " + over.join(",") : "ok");
  }
  await b.close();
})().catch((e) => { console.error("ERRO:", e.message); process.exit(1); });
