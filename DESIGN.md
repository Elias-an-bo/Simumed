# DESIGN.md — Simumed

Sistema visual da loja Simumed. Cada token traz o motivo, para que telas novas continuem no
mesmo sistema mesmo em casos que este arquivo não previu.

## Personalidade

**Precisão clínica, confiança institucional, didática.** Quem compra é coordenador de curso,
setor de compras de hospital, professor e estudante de saúde. Eles precisam sentir que estão
comprando de um fornecedor técnico e sério, não de uma loja de promoções.

- Calmo e confiante: muito branco, contraste alto, poucas cores ao mesmo tempo.
- Técnico sem ser frio: ficha técnica visível, números claros, linguagem direta.
- Nada de vermelho "promoção", contagem regressiva, pop-ups ou excesso de selos.

## Cores

| Token | Valor | Uso | Por quê |
|---|---|---|---|
| `--color-ink` | `#0A1A2F` | títulos, rodapé, faixas escuras | azul-marinho quase preto: autoridade e leitura confortável |
| `--color-navy` | `#123257` | links, ícones, botões secundários | mesma família do ink, mais leve |
| `--color-brand` | `#0B7A72` | botão principal, destaques | verde-azulado clínico (cor de jaleco/centro cirúrgico); branco sobre ele passa AA (≈5:1) |
| `--color-brand-strong` | `#08605A` | hover do botão principal | escurece mantendo o tom |
| `--color-brand-soft` | `#E6F4F2` | fundos de destaque, selos | tinta suave da cor da marca |
| `--color-accent` | `#2B6CB0` | informação, links secundários | azul "informação" sem competir com a marca |
| `--color-warn` | `#B45309` | "sob encomenda", avisos | âmbar: atenção sem alarme |
| `--color-success` | `#15803D` | "pronta entrega", pagamento aprovado | |
| `--color-danger` | `#B91C1C` | erros de formulário | só para erro, nunca para promoção |
| `--color-bg` | `#FFFFFF` | fundo | |
| `--color-surface` | `#F5F7FA` | fundo de seções e de fotos de produto | separa blocos sem linhas |
| `--color-line` | `#E2E8F0` | bordas | |
| `--color-text` | `#1C2A3A` | texto corrido | |
| `--color-muted` | `#5A6B80` | texto auxiliar | passa AA sobre branco |

Regra: no máximo **uma** cor forte por bloco (marca *ou* navy). Âmbar e verde aparecem só em selos de status.

## Tipografia

- **Títulos:** Archivo (variável, com eixo de largura). Títulos de página e de seção usam a classe `.type-wide`
  (largura 116%, peso 720): a largura é o traço da marca, por isso nenhuma palavra do título ganha cor ou itálico à parte.
  Títulos comuns (h1–h4) usam largura 104%.
- **Números de monitor e contagens:** Archivo condensada (`.type-tall`, largura 62–66%, `tabular-nums`), como os
  números de um monitor multiparamétrico.
- **Texto:** Inter (variável), 16 px, `line-height: 1.6`, linhas de até ~60–80 caracteres.
- **Logo:** Plus Jakarta Sans (só no logotipo, para manter a marca).
- Sem rótulos em CAIXA ALTA: rótulos e cabeçalhos de coluna em sentença comum.
- Fontes instaladas localmente (pacotes `@fontsource-variable`), sem depender de Google Fonts.

## Espaço, forma e profundidade

- Grade de 4 px. Seções: 96 px de respiro no desktop, 64 px no celular.
- Contêiner máximo 1240 px; margens laterais 16 px (celular), 24 px (tablet), 32 px (desktop).
- Raio: 10 px em botões e campos, 16 px em cartões, pílula em selos.
- Sombras discretas: repouso `0 1px 2px rgb(10 26 47 / 6%)`; hover `0 12px 32px -16px rgb(10 26 47 / 28%)`.
- Bordas de 1 px `--color-line` em vez de sombras fortes.

## Componentes

- **Botão principal:** fundo `brand`, texto branco, 44 px de altura mínima (toque), peso 600.
- **Botão secundário:** borda `navy`, texto `navy`, fundo branco.
- **Cartão de produto:** foto 4:3 sobre `surface`; selo de disponibilidade; nome em 2 linhas no máximo; preço grande + "no Pix" + parcelado; para itens sob orçamento, "Sob orçamento" no lugar do preço.
- **Selos:** pílula pequena, texto 12 px peso 600, fundo suave da cor do status.
- **Cabeçalho:** faixa fina superior (atendimento a instituições, WhatsApp), logo, busca larga, carrinho; navegação por categorias abaixo.
- **Rodapé:** fundo `ink`, texto claro, colunas (Loja, Atendimento, Institucional), dados legais da empresa.

## Imagens

- Fotos de produto sobre fundo claro e neutro, sem montagem.
- Sem foto ainda: ilustração da categoria (ícone de traço sobre `brand-soft`), nunca imagem quebrada.
- Fotos de ambiente (laboratório, simulação) só quando forem reais da Simumed ou de clientes.

## Movimento

A página inicial concentra todo o movimento do site, em três peças, todas sobre `ink`:

- **Microscópio 3D da marca** (abertura, à direita do título): modelado em código com three.js
  (`src/lib/three/microscope-scene.ts`), sem arquivos de modelo. As peças se encaixam na abertura (1,6 s),
  depois ele gira devagar, troca de objetiva no revólver a cada 4 s e responde ao arrasto e ao ponteiro.
  A marca "simumed" vai na frente da base e no braço. O three.js só carrega depois da página pronta
  (arquivo separado), então não atrasa a abertura do site.
- **Monitor multiparamétrico** (embaixo da abertura): ECG, pletismografia e capnografia varrendo a tela,
  com a FC piscando a cada QRS. Cores dos canais: ECG `#46D6C2`, pleth `#7CC4FF`, CO₂ `#F5B85C`.
  Fundo em papel milimetrado de ECG (`.ecg-paper`).
- **Vitrine Simumed** (seção seguinte): anel 3D só com CSS (`ProductCarousel3D`), com fotos reais de cada área,
  girando 6°/s. Arrastar, setas, teclado e botão de pausar; para com o ponteiro em cima ou foco dentro.
  O cartão da frente ganha contorno teal; atrás, a palavra "simumed" gigante em contorno com um brilho que passa.

Regras:

- Tudo pausa fora da tela e com a aba escondida.
- Com "reduzir movimento" ligado no sistema: o microscópio aparece parado (ainda gira se arrastar), as curvas
  ficam paradas, a vitrine não gira sozinha e as transições ficam instantâneas.
- No resto do site, movimento só em resposta ao usuário: 150–220 ms, `ease-out` (hover do índice de categorias,
  botões, menus). Sem parallax nem entrada animada de cada seção.

## Voz

"Você", frases curtas, termos técnicos corretos (RCP, BLS, ACLS, ATLS). Sem exageros
("o melhor do Brasil"). Sempre dizer prazo, garantia e forma de pagamento com clareza.
