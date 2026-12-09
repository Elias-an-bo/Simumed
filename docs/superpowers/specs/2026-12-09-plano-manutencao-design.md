# Plano de Manutenção Simumed — desenho

Data: 2026-12-09 · Status: em revisão pelo dono

## Por que existe

Hoje a Simumed só recebe quando uma escola compra um equipamento ou pede um reparo avulso. O dono
quer uma **assinatura** para faculdades, escolas técnicas e centros de simulação. Ela deve trazer
receita todo mês e fazer o nome da Simumed como quem cuida do laboratório inteiro.

O dono escolheu as duas coisas:

- **Caminho A:** começar pelo **plano de manutenção**, que vende o que a Simumed já faz, com uma
  **área da escola** dentro do site. As aulas de simulação prontas (cenários, checklists, debriefing)
  ficam para uma segunda etapa.
- **Opção 1 de cobertura:**
  - duas revisões preventivas por ano;
  - mão de obra dos reparos inclusa;
  - peças à parte, com desconto.

Quem usa a área da escola é o coordenador ou técnico do laboratório de simulação. Do plano ele quer
saber três coisas: que os equipamentos estão funcionando, quanto vai gastar no ano e o que foi feito
em cada aparelho.

Prazo: entrar no ar em **26/12/2026**, no mesmo deploy da página inicial 3D, quando a Netlify volta a
publicar. Assim dá tempo de oferecer o plano antes do planejamento de compras de janeiro e fevereiro.

## Objetivos

1. **Página de venda** `/plano-de-manutencao`. Mostra as faixas do plano, o que está incluso, o que
   não está, as perguntas frequentes e dois caminhos:
   - "Assinar";
   - "Pedir proposta", para instituição pública ou pagamento por empenho.
2. **Assinatura pelo site:**
   - dados da instituição (CNPJ, razão social, endereço, responsável, e-mail, telefone);
   - escolha da faixa e da forma de cobrança;
   - aceite dos termos do plano;
   - pagamento.
3. **Duas formas de cobrança online:**
   - **mensal no cartão**, cobrada sozinha todo mês pelo Mercado Pago;
   - **anual** por Pix, boleto ou cartão parcelado, em um pagamento por ano.
   - Uma terceira forma, **faturado**, é para instituição pública: a assinatura é criada pelo painel
     depois da proposta, e o pagamento é marcado à mão.
4. **Área da escola** `/area-da-escola`. Entrada por link enviado ao e-mail, sem senha. Mostra:
   - situação do plano e próxima revisão;
   - equipamentos cadastrados, cada um com histórico de atendimentos;
   - chamados: abrir com descrição e fotos, acompanhar, trocar mensagens;
   - pagamentos: faturas, recibos e cartão;
   - equipe: o responsável convida outros usuários da instituição.
5. **Painel do dono:**
   - Assinaturas: lista, situação e detalhe da instituição.
   - Chamados: fila com situação, agendamento e mensagens.
   - Registro de atendimento: preventiva ou corretiva, data, técnico, peças com valor e o que foi
     feito. O registro entra no histórico do equipamento.
   - Agendamento das revisões preventivas.
   - Configuração das faixas: preços, limites e desconto em peças.
6. **E-mails:**
   - boas-vindas com o link de acesso;
   - chamado aberto (para a escola e para a Simumed);
   - chamado atualizado;
   - revisão agendada;
   - pagamento recusado;
   - renovação do anual, 30 e 7 dias antes.
7. **Rotina diária:**
   - lembretes de renovação;
   - plano anual vencido;
   - revisões preventivas atrasadas.
   - As mesmas pendências também aparecem no início do painel. Se a rotina falhar um dia, nada se perde.

## Fora do escopo (agora)

- Aulas de simulação prontas (segunda etapa).
- Agenda de uso do laboratório.
- Emissão automática de nota fiscal de serviço. O dono emite como hoje; o painel mostra quais
  pagamentos ainda estão sem nota.
- Aplicativo de celular. A área da escola é responsiva.
- Várias unidades sob uma assinatura. Cada CNPJ ou unidade é uma assinatura; o campo "local" do
  equipamento resolve laboratórios diferentes no mesmo campus.
- Multa ou cobrança automática de fidelidade. A permanência mínima é regra do termo; o site só esconde
  o botão de cancelar antes do prazo.

## O que seria um fracasso, mesmo funcionando

- A escola paga e não vê valor. A área precisa mostrar o que foi feito: revisões, reparos e economia
  em peças.
- A Simumed fica exposta a custo sem limite: peça cara, defeito antigo coberto no primeiro mês,
  assinar, consertar e cancelar.
- Dado de uma instituição aparecer para outra.
- Dados de cartão passando pelo servidor da Simumed. Só o token de uso único do Mercado Pago passa.
- Segredo ou dado pessoal no repositório, que é público.

## Regras do plano (propostas — preços e limites editáveis no painel)

| | Essencial | Laboratório | Centro de Simulação |
|---|---|---|---|
| Equipamentos cobertos | até 5 | até 15 | até 40 |
| Mensal no cartão | R$ 390 | R$ 890 | R$ 1.890 |
| Anual (10 mensalidades) | R$ 3.900 | R$ 8.900 | R$ 18.900 |
| Revisões preventivas por ano | 2 | 2 | 2 |
| Desconto em peças | 15% | 15% | 20% |

Acima de 40 equipamentos, o caminho é "Pedir proposta".

- **Revisões:** no local, para escolas dentro da região de atendimento. Fora dela, por envio do
  equipamento.
  - A região fica nas configurações, como lista de UFs e um texto livre (ex.: "Grande São Paulo").
  - A proposta inicial é a Grande São Paulo, pelo DDD 11 do WhatsApp da Simumed; o dono confirma.
- **Frete do envio:** ida por conta da escola, volta por conta da Simumed. É a proposta; o dono confirma.
- **Mão de obra:** inclusa em reparos de equipamentos cadastrados no plano.
- **Peças:** com desconto e orçadas antes da troca. Nada é trocado sem o "ok" da escola no chamado.
- **Carência de 30 dias** para reparos corretivos. A primeira revisão serve de **vistoria de entrada**:
  defeito que já existia antes é orçado à parte, com o desconto do plano.
- **Permanência mínima de 6 meses** no mensal. Depois disso, cancela quando quiser, pela área da escola.
  O anual vale pelo ano pago.
- Carência (dias) e permanência (meses) ficam nas configurações. A assinatura grava os valores
  vigentes no dia em que foi feita.
- **Renovação do anual:**
  - 30 dias antes do fim, o sistema cria a fatura do ano seguinte e manda o link por e-mail;
  - a escola paga pela área, com Pix, boleto ou cartão;
  - um lembrete sai 7 dias antes;
  - sem pagamento até 15 dias depois do fim, a assinatura vira "vencida": a área continua acessível,
    só leitura, mas não abre chamados novos.
- **Resposta ao chamado:** em até 1 dia útil, o mesmo prazo prometido hoje nos orçamentos.
- **Equipamento a mais que o limite da faixa:** a escola muda de faixa; troca de faixa é pelo painel,
  a pedido.
- **Mensal em atraso:**
  - quando o Mercado Pago não consegue cobrar, a situação vira "em atraso" e a escola recebe e-mail;
  - a escola continua abrindo chamados, mas o painel avisa o dono;
  - depois que o Mercado Pago desiste de cobrar, a assinatura é cancelada.

Os termos do plano (`/plano-de-manutencao/termos`) levam essas regras. O dono revisa o texto antes do
lançamento, como fez com os outros textos legais.

## Caminhos considerados

**Produto (decidido pelo dono):**

- A. Plano de manutenção primeiro. **Escolhido.**
- B. Aulas de simulação primeiro. Rejeitado agora: cada cenário precisa ser escrito e revisado por
  profissional de saúde, e já existem plataformas parecidas.
- C. Tudo de uma vez. Rejeitado: demora e não vende nada no meio-tempo.

**Cobertura (decidido pelo dono):**

1. Preventiva com mão de obra e peças com desconto. **Escolhido.**
2. Só preventiva.
3. Tudo incluso, com peças.

**Cobrança mensal (decisão técnica):**

- **Assinatura do Mercado Pago com o cartão digitado no próprio site.** Usa o contrato "sem plano,
  autorizado": o formulário de cartão do Mercado Pago, que o checkout já usa, gera um token de uso
  único, e o servidor cria a assinatura em `/preapproval` com preço e frequência tirados do banco.
  **Escolhido:** a escola não sai do site, a cobrança se repete sozinha e o cartão nunca passa pelo
  servidor.
- Assinatura pela página do Mercado Pago (status "pending" e redirecionamento). Rejeitado: tira a
  escola do site na hora de pagar.
- Outro sistema de cobrança (Asaas, Pagar.me). Rejeitado: nova conta e novas taxas, e o Mercado Pago
  já está ligado.

**Cobrança anual:** um pagamento avulso, com o mesmo código de Pix, boleto e cartão do checkout,
ligado a uma fatura da assinatura.

**Entrada na área da escola:**

- **Link por e-mail, sem senha.** **Escolhido.** O link vale 15 minutos e uma vez só. Não há senha
  para esquecer ou vazar, e o e-mail institucional já prova quem é.
- Senha. Rejeitado: exige fluxo de recuperação e cria mais um segredo para proteger.
- Entrar com Google. Rejeitado: nem toda instituição usa Google, e exige configuração externa.

**Rotina diária:** Netlify Scheduled Function, que existe no plano grátis, chamando uma rota interna
protegida por segredo. As pendências também aparecem no painel, então nada depende só dela.

## Como fica

### Dados novos (Prisma)

- **Institution:** nome, razão social, CNPJ (único), endereço completo, telefone e data de criação.
- **ClientUser:** instituição, nome, e-mail (único), papel e último acesso.
  - Papel `OWNER`: responsável, gerencia equipe e pagamento.
  - Papel `MEMBER`: abre e acompanha chamados.
  - `sessionVersion`: derruba sessões quando o usuário é removido.
- **LoginToken:** usuário, hash do token (único), validade e momento de uso. Só o hash é gravado.
- **PlanTier:** slug, nome, limite de equipamentos, preço mensal e anual (centavos), revisões por ano,
  desconto em peças (%), ativo e posição. Editável no painel.
- **Subscription:**
  - número e instituição;
  - faixa e preço no momento da assinatura (o preço não muda sozinho se a tabela mudar);
  - cobrança: `MONTHLY_CARD`, `ANNUAL` ou `INVOICED`;
  - situação: `PENDING`, `ACTIVE`, `PAST_DUE`, `CANCELED` ou `EXPIRED`;
  - id da assinatura no Mercado Pago (único) e período atual (início e fim);
  - data de início, fim da carência e fim da permanência mínima;
  - cancelamento e versão do termo aceito, com quem aceitou e quando.
- **Invoice (fatura):**
  - assinatura, valor, período e vencimento;
  - forma de pagamento e situação;
  - id do pagamento no Mercado Pago (único);
  - dados de Pix e boleto, data de pagamento;
  - marcação "nota fiscal emitida".
- **Equipment:**
  - instituição, tipo (simulador, modelo anatômico, microscópio, software, outro), nome, marca,
    modelo, nº de série e local;
  - situação: funcionando, em manutenção ou fora de uso;
  - "coberto desde" e "arquivado em". Arquivar tira o equipamento do limite e mantém o histórico.
- **Ticket (chamado):**
  - número, instituição, equipamento (opcional) e quem abriu;
  - tipo: corretiva, preventiva ou dúvida;
  - situação: aberto, em análise, aguardando a escola, agendado, em reparo, concluído ou cancelado;
  - título, descrição, data agendada e data de conclusão.
- **TicketMessage:** chamado, autor (escola ou Simumed, com nome), texto, anexos (chaves de arquivo)
  e marca de "nota interna", que a escola não vê.
- **ServiceRecord (atendimento):**
  - equipamento e chamado;
  - tipo, data e técnico;
  - o que foi feito;
  - peças: descrição, valor cheio e valor com desconto;
  - valor de referência da mão de obra, o que seria cobrado num reparo avulso.
  - Alimenta o histórico do equipamento e o resumo "economia no ano": mão de obra de referência mais
    o desconto nas peças.
- **QuoteType** ganha `MAINTENANCE_PLAN`, para o "Pedir proposta".
- **Settings** ganha a região de atendimento no local (lista de UFs) e a versão vigente do termo.

### Segurança

- **Sessão da escola:**
  - cookie próprio (`simumed_escola`), JWT com `aud: "escola"`;
  - a sessão do painel passa a exigir `aud: "admin"`, para um token de um não valer no outro;
  - a sessão guarda o id do usuário e a `sessionVersion`.
- **Toda consulta da área filtra pela instituição da sessão.** Testes cobrem tentar abrir chamado,
  equipamento ou fatura de outra instituição.
- **Pedido de link de acesso:**
  - limite por IP e por e-mail;
  - a resposta é sempre igual, exista o e-mail ou não;
  - campo-isca contra robôs.
- **Fotos de chamado:** guardadas privadas (Netlify Blobs com chave aleatória), entregues só por uma
  rota que confere a sessão (escola da mesma instituição, ou admin). JPG, PNG ou WebP, até 5 MB,
  convertidas para WebP como as fotos de produto.
- **Assinatura no Mercado Pago:**
  - o navegador manda só a faixa escolhida e o token do cartão;
  - preço, frequência e `external_reference` saem do servidor;
  - botão protegido contra duplo envio;
  - o token nunca é gravado nem logado.
- **Webhook:**
  - a rota atual passa a tratar também `subscription_preapproval` e `subscription_authorized_payment`;
  - sempre com a assinatura HMAC conferida;
  - o servidor busca o recurso na API e nunca confia no corpo da notificação;
  - aplicação idempotente.
  - Pagamentos de fatura anual usam `external_reference` com prefixo `fatura:`, para não se confundirem
    com pedidos da loja.
- **Cancelar** pela área da escola: só o `OWNER` cancela, e só depois da permanência mínima. Mapeia
  para `PUT /preapproval/{id}` com `status: "cancelled"`.
- **LGPD:** a política de privacidade ganha a seção de usuários da área da escola e dos dados de
  equipamentos e chamados.

### Páginas

- **Site:**
  - `/plano-de-manutencao`;
  - `/plano-de-manutencao/assinar?faixa=...`;
  - `/plano-de-manutencao/termos`;
  - `/plano-de-manutencao/pronto` (depois de pagar).
  - A página `/manutencao` ganha um bloco que leva ao plano.
  - O menu ganha "Plano de manutenção" e um link "Área da escola" no topo.
- **Área da escola:**
  - `/area-da-escola/entrar`;
  - `/area-da-escola` (início: situação do plano, próxima revisão, chamados abertos, economia no ano);
  - `/area-da-escola/equipamentos` e `/equipamentos/[id]`;
  - `/area-da-escola/chamados`, `/chamados/novo` e `/chamados/[numero]`;
  - `/area-da-escola/pagamentos`;
  - `/area-da-escola/equipe`.
  - Ficam fora do índice de busca e protegidas no `proxy.ts`.
- **Painel:**
  - `/admin/assinaturas` e `/admin/assinaturas/[id]`;
  - `/admin/chamados` e `/admin/chamados/[numero]`;
  - faixas do plano em `/admin/configuracoes`;
  - cartões de pendências no início do painel: chamados sem resposta há mais de 1 dia útil, revisões
    a agendar, pagamentos em atraso e faturas sem nota.

### Assinar quando a instituição já existe

- O CNPJ já tem assinatura ativa: a página explica e leva para a área da escola.
- O CNPJ existe sem assinatura ativa: reaproveita a instituição.
- O e-mail do responsável já é usuário: reaproveita o usuário.
- A assinatura nasce `PENDING` e só fica `ACTIVE` quando o pagamento é confirmado. Uma assinatura
  `PENDING` com mais de 7 dias é cancelada pela rotina diária.
- O e-mail de boas-vindas com o link de acesso sai na confirmação do pagamento.

### Loja sem pagamento online

Se o pagamento online não estiver configurado, a página do plano mostra só "Pedir proposta", como a
loja já faz com o carrinho.

### Testes

- **Vitest:**
  - regras do plano (limite de equipamentos, carência, permanência);
  - transições de situação de chamado e de assinatura;
  - mapeamento do webhook;
  - token de acesso (hash, validade, uso único);
  - isolamento entre instituições;
  - `aud` das sessões.
- **Playwright**, com o provedor de pagamento de teste estendido para assinaturas:
  - assinar o plano, entrar pela área com link e cadastrar equipamento;
  - abrir chamado com foto;
  - o dono responde e registra o atendimento;
  - a escola vê o histórico.

## Restrições

- Custo fixo zero: Neon grátis, Netlify grátis, Mercado Pago só com taxa por cobrança.
- Créditos da Netlify: depois de 26/12, cada deploy gasta 15 créditos. O plano entra no deploy de
  26/12, num único push.
- Next.js 16: ler o guia em `node_modules/next/dist/docs/` antes de escrever código, como pede o
  `AGENTS.md`.
- Repositório público: nada de segredo, custo ou dado pessoal no git.
- Os textos legais (termos do plano e a seção nova da privacidade) passam pela revisão do dono antes
  de publicar.

## O que o dono faz antes do lançamento

- Revisar os termos do plano e a seção nova da política de privacidade.
- No painel do Mercado Pago (Suas integrações → Webhooks), marcar também os eventos de assinatura.
  Os pagamentos avulsos já estão marcados.
- Fazer uma assinatura real de teste com o próprio cartão e cancelar em seguida, como no teste de
  compra da loja.

O segredo da rotina diária vai direto para as variáveis da Netlify, sem passar pelo chat.

## Fica a critério de quem implementa

- Componentes, layout e textos das telas, seguindo o visual atual do site.
- Texto dos e-mails, no estilo dos e-mails de pedido e orçamento.
- Estrutura interna do código e divisão em módulos.
- Uma faixa a mais ou a menos no futuro: as faixas são dados, não código.
