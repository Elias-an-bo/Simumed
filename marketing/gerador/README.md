# Gerador das artes e vídeos das redes sociais

Fonte das imagens em `marketing/perfil`, `marketing/posts` e `marketing/videos`.
Usa o Playwright e o Chromium já instalados na sessão, as fontes de `node_modules`,
as fotos de `public/fotos/<SKU>/1.webp` e o catálogo `data/catalogo.json`.
Os caminhos esperam o repositório em `/home/user/Simumed`.

## Artes (carrosséis, posts, kit de perfil)

    cd marketing/gerador
    node artes.cjs            # gera tudo em out/
    node artes.cjs c3         # só o que começa com "c3"

As specs ficam no próprio `artes.cjs` (kit, C1, C2, C3, S1–S4). O script avisa
"VAZA" quando algum texto passa da borda; corrija antes de publicar.
Copie o resultado de `out/` para `marketing/posts` ou `marketing/perfil`.

PDF do carrossel para o LinkedIn (uma página por slide):

    python3 -c "import glob;from PIL import Image as I;f=sorted(glob.glob('out/c3-*.jpg'));im=[I.open(x).convert('RGB') for x in f];im[0].save('c3-microscopios.pdf',save_all=True,append_images=im[1:],resolution=150)"

## Vídeos verticais (Reels, Shorts, LinkedIn)

A abertura "3d" usa a cena do microscópio do site, empacotada uma vez:

    npx esbuild src/lib/three/microscope-scene.ts --bundle --format=iife --global-name=MS --minify --outfile=marketing/gerador/microscope.js

Depois:

    cd marketing/gerador
    node videos.cjs v-anatomia          # grava v-anatomia.mp4 (1080×1920, 30 fps)
    node videos.cjs v-anatomia 2,9,18   # só prévias desses segundos

Os roteiros ficam em `VIDEOS` no `videos.cjs`; o visual em `reel-tpl.html`.

## Publicação

O agendamento é feito no Buffer (organização "My organization"). Para anexar uma
arte, envie a imagem pelo link público do arquivo neste repositório, usando o
SHA do commit (o link pelo nome do branch pode vir de cache antigo):
`https://raw.githubusercontent.com/elias-an-bo/simumed/<SHA>/marketing/...`
