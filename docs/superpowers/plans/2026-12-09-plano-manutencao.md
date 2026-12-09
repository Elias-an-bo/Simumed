# Plano de Manutenção por assinatura — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vender e operar o Plano de Manutenção pelo site: página de venda, assinatura (mensal no cartão pelo Mercado Pago, anual por fatura, faturado pelo painel), área da escola com link por e-mail, chamados com fotos, histórico de atendimentos, painel do dono e rotina diária. No ar no deploy de 26/12/2026.

**Architecture:** Tudo no app Next.js atual. Regras do plano em funções puras (`src/lib/plano/regras.ts`), testadas sem banco; serviços com Prisma em `src/lib/plano/*` e `src/lib/escola/*`; páginas só chamam serviços. A cobrança mensal usa `/preapproval` do Mercado Pago com o token do Card Payment Brick; a anual reaproveita o pagamento avulso do checkout, ligado a uma fatura por `external_reference = "fatura:<id>"`. A área da escola tem sessão própria (`aud: "escola"`), e toda consulta recebe o `institutionId` da sessão.

**Tech Stack:** Next.js 16.4 (App Router, `src/proxy.ts`), React 19, TypeScript, Tailwind 4, Prisma 7 + Postgres (Neon), zod 4, jose, sharp, @netlify/blobs, nodemailer, Vitest (unit + integration com `simumed_test`), Playwright (porta 3100, `PAYMENT_PROVIDER=fake`).

**Spec:** `docs/superpowers/specs/2026-12-09-plano-manutencao-design.md`

## Global Constraints

- Antes de escrever código, ler o guia em `node_modules/next/dist/docs/` (pedido do `AGENTS.md`). Rotas protegidas ficam em `src/proxy.ts` (não existe `middleware.ts`).
- Repositório **público**: nada de segredo, custo, dado pessoal ou lista de clientes no git. Segredos só nas variáveis da Netlify.
- Valores sempre em centavos (inteiro). Exibição com `formatBRL`.
- Faixas iniciais (dados, editáveis no painel), slug / nome / limite / mensal / anual / revisões / desconto em peças:
  - `essencial` / Essencial / 5 / 39000 / 390000 / 2 / 15
  - `laboratorio` / Laboratório / 15 / 89000 / 890000 / 2 / 15
  - `centro-de-simulacao` / Centro de Simulação / 40 / 189000 / 1890000 / 2 / 20
- Regras fixas do desenho: carência 30 dias; permanência mínima 6 meses (só mensal); renovação do anual com fatura 30 dias antes, lembrete 7 dias antes, `EXPIRED` 15 dias depois do fim; `PENDING` cancelada após 7 dias; link de acesso vale 15 minutos e uma vez; resposta ao chamado em 1 dia útil; região inicial "Grande São Paulo" (UF `SP`).
- Todo texto visível em português do Brasil, no visual atual do site (`btn`, `field`, `--radius-control`, cores `brand`, `ink`, `muted`, `surface`, `line`).
- O branch `claude/sweet-goldberg-qigti6` entra inteiro no deploy de 26/12. Cada commit enviado precisa estar publicável: `npm run lint` e `npm test` verdes, migrações só aditivas. Depois de 26/12, cada deploy gasta 15 créditos: juntar os pushes.
- O token de cartão nunca é gravado nem logado. Preço, frequência e `external_reference` sempre saem do servidor.
- Custo fixo zero: só recursos do plano grátis (Neon, Netlify Functions agendadas, Netlify Blobs).

## Review Focus

1. **Link de acesso aberto por robô de e-mail** (Outlook/Gmail "links seguros" visitam a URL antes da pessoa) → a visita GET só mostra o botão "Entrar"; o token só é gasto no POST desse botão. Teste no Task 3.
2. **Clique duplo ou duas abas em "Assinar"** → uma única assinatura no Mercado Pago; a segunda chamada responde "pagamento já em processamento". Teste no Task 5.
3. **Webhook repetido ou fora de ordem** (cobrança aprovada antes do `authorized`; cobrança antiga aprovada depois da nova; aviso de assinatura cancelada seguido de "authorized") → aplicação idempotente, período nunca anda para trás, `CANCELED` nunca volta sozinho para `ACTIVE`. Testes no Task 6.
4. **Ação do servidor chamada direto com id de outra instituição** (sem passar pela tela) → "não encontrado" e nada muda. Teste no Task 8 (equipamento) e Task 9 (chamado, foto).
5. **Foto inválida no chamado** (PDF renomeado para .jpg, arquivo de 8 MB, 10 fotos de uma vez) → recusada pelo conteúdo, não pela extensão; no máximo 3 por mensagem. Teste no Task 9.

---

### Task 1: Banco, faixas e regras do plano

**Files:**
- Modify: `prisma/schema.prisma`; Create: migração `prisma/migrations/<data>_plano_manutencao/` (via `npx prisma migrate dev --name plano_manutencao --create-only`, conferir o SQL)
- Modify: `prisma/seed.ts` (faixas, só cria o que falta; também no `--only-missing`)
- Create: `src/lib/plano/regras.ts`, `src/lib/plano/labels.ts`
- Test: `tests/unit/plano-regras.test.ts`

**Interfaces:**
- Produces (schema): enums `ClientRole {OWNER MEMBER}`, `Billing {MONTHLY_CARD ANNUAL INVOICED}`, `SubscriptionStatus {PENDING ACTIVE PAST_DUE CANCELED EXPIRED}`, `InvoiceStatus {OPEN PAID CANCELED}`, `EquipmentType {SIMULATOR ANATOMICAL_MODEL MICROSCOPE SOFTWARE OTHER}`, `EquipmentStatus {WORKING IN_MAINTENANCE OUT_OF_SERVICE}`, `TicketType {CORRECTIVE PREVENTIVE QUESTION}`, `TicketStatus {OPEN ANALYZING WAITING_SCHOOL SCHEDULED IN_REPAIR DONE CANCELED}`, `ServiceType {PREVENTIVE CORRECTIVE}`, `MessageAuthor {SCHOOL STAFF}`; `QuoteType` ganha `MAINTENANCE_PLAN`.
- Produces (models, campos além de `id`/`createdAt`/`updatedAt`):
  - `Institution`: `name`, `legalName`, `cnpj @unique` (só dígitos), `cep`, `street`, `streetNumber`, `complement?`, `district`, `city`, `state`, `phone`.
  - `ClientUser`: `institutionId`, `name`, `email @unique` (minúsculo), `role ClientRole`, `sessionVersion Int @default(0)`, `lastLoginAt?`, `removedAt?`.
  - `LoginToken`: `userId`, `tokenHash @unique`, `expiresAt`, `usedAt?`.
  - `PlanTier`: `slug @unique`, `name`, `equipmentLimit`, `monthlyCents`, `annualCents`, `revisionsPerYear @default(2)`, `partsDiscountPercent`, `active @default(true)`, `position`.
  - `Subscription`: `number Int @unique @default(autoincrement())`, `accessToken @unique` (para a página "pronto"), `institutionId`, `tierId`, retrato da faixa (`tierName`, `priceCents`, `equipmentLimit`, `revisionsPerYear`, `partsDiscountPercent`), `billing`, `status @default(PENDING)`, `mpPreapprovalId String? @unique`, `graceDays`, `minMonths` (retrato das configurações), `startedAt?`, `currentPeriodStart?`, `currentPeriodEnd?`, `graceEndsAt?`, `minTermEndsAt?`, `canceledAt?`, `cancelReason?`, `termsVersion`, `termsAcceptedAt`, `termsAcceptedById?`, `termsAcceptedIp?`.
  - `SubscriptionEvent` (escolha de implementação: trilha e idempotência, como `OrderEvent`): `subscriptionId`, `type`, `message`, `dedupeKey String? @unique`.
  - `Invoice`: `number @unique @default(autoincrement())`, `subscriptionId`, `amountCents`, `periodStart`, `periodEnd`, `dueAt`, `status InvoiceStatus @default(OPEN)`, `method PaymentMethod?`, `paymentId String? @unique`, `authorizedPaymentId String? @unique`, `paymentStatus?`, `installments @default(1)`, `pixQrCode?`, `pixQrCodeBase64?`, `pixExpiresAt?`, `boletoUrl?`, `paidAt?`, `nfIssued Boolean @default(false)`.
  - `Equipment`: `institutionId`, `type`, `name`, `brand?`, `model?`, `serialNumber?`, `location?`, `status @default(WORKING)`, `coveredSince`, `archivedAt?`.
  - `Ticket`: `number @unique @default(autoincrement())`, `institutionId`, `equipmentId?`, `openedById?`, `type`, `status @default(OPEN)`, `title`, `description`, `inGracePeriod Boolean @default(false)`, `scheduledFor?`, `firstResponseAt?`, `closedAt?`.
  - `TicketMessage`: `ticketId`, `author MessageAuthor`, `authorName`, `clientUserId?`, `body`, `attachments String[]`, `internal Boolean @default(false)`.
  - `ServiceRecord`: `equipmentId`, `ticketId?`, `type ServiceType`, `performedAt`, `technician`, `description`, `parts Json` (lista `{description, fullCents, discountedCents}`), `laborReferenceCents`.
  - `Settings` ganha `serviceRegionUfs String[] @default(["SP"])`, `serviceRegionLabel String @default("Grande São Paulo")`, `planTermsVersion String @default("2026-12")`, `planGraceDays Int @default(30)`, `planMinMonths Int @default(6)`.
  - Índices em toda chave estrangeira e em `(institutionId, status)` de `Ticket` e `Subscription`.
- Produces (`src/lib/plano/regras.ts`, puro, `now` sempre parâmetro):
  - `addMonths(d: Date, n: number): Date` (31/01 + 1 → 28 ou 29/02); `addBusinessDays(d: Date, n: number): Date` (pula sábado e domingo).
  - `activationDates(now: Date, s: { billing: Billing; graceDays: number; minMonths: number }): { startedAt; currentPeriodStart; currentPeriodEnd; graceEndsAt; minTermEndsAt: Date | null }` (mensal +1 mês; anual e faturado +12 meses; `minTermEndsAt` só no mensal).
  - `coverage(sub: { status; graceEndsAt: Date | null }, now: Date): { canOpenTickets: boolean; correctiveCovered: boolean }` (`ACTIVE`/`PAST_DUE` abrem chamado; corretiva coberta só depois da carência).
  - `canCancel(sub: { billing; status; minTermEndsAt: Date | null }, role: ClientRole, now: Date): { ok: true } | { ok: false; reason: string }`.
  - `equipmentLimitReached(activeCount: number, limit: number): boolean`.
  - `TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]>` e `canTransition(from, to): boolean` (`DONE` e `CANCELED` são finais; o resto pode ir para qualquer não final e para `DONE`/`CANCELED`).
  - `annualRenewalStep(sub: { billing; status; currentPeriodEnd: Date | null }, hasOpenRenewalInvoice: boolean, now: Date): "create-invoice" | "remind" | "expire" | null` (`ANNUAL` e `INVOICED` recebem fatura e lembrete; só `ANNUAL` vira `"expire"`: o faturado vencido fica com o dono, pelo painel; `MONTHLY_CARD` → sempre null).
  - `nextSubscriptionStatus(current: SubscriptionStatus, ev: { kind: "preapproval"; status: string } | { kind: "charge"; approved: boolean }): SubscriptionStatus`.
  - `revisionsDue(sub: { startedAt: Date; revisionsPerYear: number }, preventivesThisContractYear: number, now: Date): number` (espera 1 revisão a partir de 30 dias do início e a 2ª a partir de 6 meses; o ano do contrato recomeça a cada aniversário).
  - `yearSavingsCents(records: { laborReferenceCents: number; parts: { fullCents: number; discountedCents: number }[] }[]): number`.
- Produces (`labels.ts`): rótulos pt-BR de cada enum (`SUBSCRIPTION_STATUS_LABEL`, `TICKET_STATUS_LABEL`, `EQUIPMENT_TYPE_LABEL`, …) e `BILLING_LABEL`.

- [ ] **Teste (falha):** em `tests/unit/plano-regras.test.ts`:
  - `addMonths(new Date("2027-01-31"), 1)` → `2027-02-28`; `addBusinessDays(sexta 18/12/2026, 1)` → segunda 21/12.
  - `activationDates(10/01/2027, {billing:"MONTHLY_CARD", graceDays:30, minMonths:6})` → fim do período 10/02, carência 09/02, permanência 10/07; com `ANNUAL` → fim 10/01/2028 e `minTermEndsAt` null.
  - `coverage({status:"ACTIVE", graceEndsAt: amanhã}, hoje)` → `{canOpenTickets:true, correctiveCovered:false}`; `EXPIRED` → não abre; `PAST_DUE` abre.
  - `canCancel`: `MEMBER` → não; `OWNER` antes da permanência → não, com motivo citando a data; depois → ok; `ANNUAL` → não.
  - `equipmentLimitReached(5, 5)` → true; `(4, 5)` → false.
  - `canTransition("DONE","OPEN")` → false; `("OPEN","SCHEDULED")` → true.
  - `annualRenewalStep` com fim em 30 dias e sem fatura → `"create-invoice"`; 7 dias, com fatura → `"remind"`; 16 dias depois do fim → `"expire"`; mensal → null.
  - `nextSubscriptionStatus("PENDING", preapproval "authorized")` → `ACTIVE`; `("CANCELED", preapproval "authorized")` → `CANCELED`; `("ACTIVE", charge recusada)` → `PAST_DUE`; `("PAST_DUE", charge aprovada)` → `ACTIVE`; `("ACTIVE", preapproval "cancelled")` → `CANCELED`; `("ACTIVE", preapproval "paused")` → `PAST_DUE`; `("EXPIRED", charge aprovada)` → `EXPIRED`; `("PENDING", charge aprovada)` → `ACTIVE`; `("PENDING", charge recusada)` → `PENDING`.
  - `revisionsDue(início há 40 dias, 0 feitas)` → 1; há 7 meses com 1 feita → 1; há 12 meses e 10 dias com 0 no novo ano → 0; há 13 meses e 5 dias com 0 no novo ano → 1.
  - `yearSavingsCents([{laborReferenceCents: 25000, parts:[{fullCents:10000, discountedCents:8500}]}])` → 26500.
- [ ] Rodar `npx vitest run tests/unit/plano-regras.test.ts` → falha (módulo inexistente).
- [ ] Alterar o schema, criar a migração, conferir que o SQL só cria/adiciona (o `ALTER TYPE "QuoteType" ADD VALUE` fica sozinho), implementar `regras.ts` e `labels.ts`, faixas no seed.
- [ ] Rodar `npx prisma generate && npm run lint && npx vitest run` → passa; `npm run test:integration` → passa (migração aplica no banco de teste).
- [ ] Commit `feat(plano): banco, faixas e regras do plano de manutenção`.

### Task 2: Sessão com público (admin × escola)

**Files:**
- Modify: `src/lib/auth/token.ts`, `src/lib/auth/session.ts`, `src/proxy.ts`
- Create: `src/lib/escola/session.ts`
- Test: `tests/unit/session.test.ts` (estender)

**Interfaces:**
- Consumes: `ClientUser` (Task 1).
- Produces:
  - `signSession(subjectId, secret, ttlSeconds?, version?, audience: "admin" | "escola" = "admin")`; `verifySession(token, secret, audience: "admin" | "escola" = "admin"): Promise<{ adminId: string; version: number } | null>` (o nome do campo fica `adminId` para não mexer nos chamadores; na escola ele é o id do `ClientUser`). Token sem `aud` ou com outro `aud` é rejeitado. Consequência aceita: o dono entra de novo no painel uma vez depois do deploy.
  - `SCHOOL_COOKIE = "simumed_escola"`, `SCHOOL_SESSION_TTL_SECONDS = 14 * 24 * 3600`.
  - `createSchoolSession(userId: string, version: number)`, `destroySchoolSession()`, `getSchoolSession(): Promise<{ user: { id; name; email; role }; institution: { id; name } } | null>` (confere `sessionVersion` e `removedAt == null`), `requireSchool()` (redireciona para `/area-da-escola/entrar`), `requireSchoolOwner()`.
  - `proxy.ts`: matcher `["/admin/:path*", "/area-da-escola/:path*"]`; na área, libera `/area-da-escola/entrar` e subcaminhos, confere o cookie da escola com `aud "escola"` e põe `x-robots-tag: noindex`.
- [ ] **Teste (falha):** token de escola não vale em `verifySession(..., "admin")` e vice-versa; token antigo sem `aud` não vale como admin; os testes atuais continuam passando.
- [ ] Rodar `npx vitest run tests/unit/session.test.ts` → falha.
- [ ] Implementar (no `jose`: `setAudience` e `jwtVerify(..., { audience })`).
- [ ] Rodar `npm run lint && npx vitest run` → passa; `npm run test:e2e -- tests/e2e/admin.spec.ts --trace off` → passa.
- [ ] Commit `feat(escola): sessão própria da área da escola`.

### Task 3: Entrada por link no e-mail

**Files:**
- Create: `src/lib/escola/login-token.ts`, `src/lib/escola/auth-actions.ts`, `src/lib/plano/emails.ts` (só `sendLoginLink` aqui; os demais entram nos tasks seguintes)
- Create: `src/app/(escola)/area-da-escola/entrar/page.tsx`, `src/app/(escola)/area-da-escola/entrar/confirmar/page.tsx`, `src/app/(escola)/layout.tsx` (layout simples, sem o assistente do site)
- Test: `tests/integration/login-token.test.ts`

**Interfaces:**
- Consumes: Task 2 (`createSchoolSession`).
- Produces:
  - `createLoginToken(userId: string, now = new Date()): Promise<string>` (32 bytes aleatórios em base64url; grava só o SHA-256; validade 15 min).
  - `consumeLoginToken(token: string, now = new Date()): Promise<{ userId: string } | null>` (um único `updateMany` com `tokenHash`, `usedAt: null`, `expiresAt > now`; vale só se `count === 1`; usuário removido → null).
  - `loginLinkUrl(token: string): string` → `${siteUrl}/area-da-escola/entrar/confirmar?t=<token>`.
  - `requestLoginLinkAction(prev, fd)`: campo-isca `website`; limite `login-link:ip:<ip>` 5 em 10 min e `login-link:email:<email>` 3 em 15 min; resposta sempre `{ status: "sent" }` com o texto "Se o e-mail estiver cadastrado, enviamos um link de acesso. Ele vale por 15 minutos."; só envia se o usuário existe, não foi removido e a instituição tem alguma assinatura que não seja `PENDING`.
  - `confirmLoginAction(fd)`: lê `t` do formulário, consome, grava `lastLoginAt`, cria a sessão e redireciona para `/area-da-escola`; token inválido → volta para `/entrar?erro=link` ("Link vencido ou já usado. Peça outro.").
  - A página `confirmar` (GET) **não consome**: mostra só o botão "Entrar na área da escola", que envia o POST.
- [ ] **Teste (falha):** token gravado só como hash (o texto do token não aparece no banco); vale uma vez (segunda chamada → null); vencido após 15 min (`now` + 16 min → null); usuário com `removedAt` → null; duas chamadas simultâneas com `Promise.all` → só uma devolve o usuário.
- [ ] Rodar `npm run test:integration -- tests/integration/login-token.test.ts` → falha.
- [ ] Implementar serviço, ações e páginas.
- [ ] Rodar o teste → passa; `npm run lint` → passa.
- [ ] Commit `feat(escola): entrada por link de uso único`.

### Task 4: Assinatura no provedor de pagamento (Mercado Pago e teste)

**Files:**
- Modify: `src/lib/payments/types.ts`, `src/lib/payments/mercado-pago.ts`, `src/lib/payments/fake.ts`
- Test: `tests/unit/mp-subscription.test.ts`

**Interfaces:**
- Produces (em `types.ts`):
  - `PaymentOrder` ganha `description?: string` e `externalReference?: string`. O Mercado Pago usa `order.description ?? "Pedido N — Simumed"` e `order.externalReference ?? order.id`; pedidos da loja não mudam.
  - `SubscriptionRequest { subscriptionId: string; reason: string; amountCents: number; payerEmail: string; cardToken: string; backUrl: string }`.
  - `ProviderSubscription { id: string; status: string; externalReference: string | null; nextPaymentDate: Date | null }`.
  - `AuthorizedPayment { id: string; preapprovalId: string; status: string; paymentId: string | null; paymentStatus: string | null; amountCents: number; debitDate: Date | null }`.
  - `PaymentProvider` ganha `createSubscription(req, attempt: number): Promise<ProviderSubscription>`, `getSubscription(id)`, `cancelSubscription(id): Promise<void>`, `updateSubscriptionCard(id, cardToken): Promise<void>`, `getAuthorizedPayment(id): Promise<AuthorizedPayment>`.
- Mercado Pago (antes de codar, conferir os campos na referência de Assinaturas com a skill `mercadopago:mp-integrate`, opção Subscriptions):
  - `POST /preapproval` com `reason`, `external_reference: subscriptionId`, `payer_email`, `card_token_id`, `auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: amountCents/100, currency_id: "BRL" }`, `back_url`, `status: "authorized"`; `x-idempotency-key: <subscriptionId>-assinatura-<attempt>`.
  - `GET /preapproval/{id}`; `PUT /preapproval/{id}` com `{ status: "cancelled" }` e com `{ card_token_id }`; `GET /authorized_payments/{id}`.
- Fake: `cardToken === "recusar"` → `status: "rejected"`; senão `"authorized"`; `getSubscription` → `authorized`; `getAuthorizedPayment` → `processed` com pagamento `approved`.
- [ ] **Teste (falha):** com `fetch` simulado (`vi.stubGlobal`), `createSubscription` manda o corpo acima com valor `390` para `39000` centavos e o cabeçalho de idempotência; o token não aparece em mensagem de erro (erro 400 do MP → `Error` sem o token); `createPayment` com `externalReference: "fatura:abc"` manda `external_reference: "fatura:abc"` e a descrição dada; sem os campos novos, o corpo de pedido continua igual ao de hoje.
- [ ] Rodar `npx vitest run tests/unit/mp-subscription.test.ts` → falha.
- [ ] Implementar nos dois provedores.
- [ ] Rodar `npm run lint && npx vitest run` → passa.
- [ ] Commit `feat(pagamentos): assinatura recorrente no Mercado Pago`.

### Task 5: Assinar o plano (serviço)

**Files:**
- Create: `src/lib/plano/assinar.ts`, `src/lib/plano/schema.ts`, `src/lib/plano/faturas.ts`
- Modify: `src/lib/plano/emails.ts` (`sendWelcome`)
- Test: `tests/integration/plano-assinar.test.ts`

**Interfaces:**
- Consumes: Task 1 (`activationDates`), Task 3 (`createLoginToken`, `loginLinkUrl`), Task 4 (provedor).
- Produces:
  - `signupSchema` (zod): `tierSlug`, `billing: "MONTHLY_CARD" | "ANNUAL"`, instituição (`name`, `legalName`, `cnpj` válido por `isValidCNPJ`, `cep`, `street`, `streetNumber`, `complement?`, `district`, `city`, `state` UF), responsável (`name`, `email`, `phone`), `acceptTerms: true`, campo-isca `website` vazio.
  - `class SignupError { code: "already-active" | "email-other-institution" | "tier-unavailable" | "busy" | "not-payable" }` com mensagem pt-BR.
  - `startSignup(input, ip: string): Promise<{ subscriptionId: string; accessToken: string; invoiceId: string | null }>`:
    - CNPJ com assinatura `ACTIVE`/`PAST_DUE` → `already-active`.
    - Reaproveita instituição pelo CNPJ **sem alterar** os dados gravados; reaproveita usuário pelo e-mail se for da mesma instituição; e-mail de outra instituição → `email-other-institution`.
    - Cancela `PENDING` antigas da instituição (motivo "substituída por nova tentativa").
    - Cria `Subscription PENDING` com retrato da faixa e de `planGraceDays`, `planMinMonths`, `planTermsVersion`, aceite (quem, quando, IP).
    - `ANNUAL`: cria a `Invoice OPEN` do primeiro ano (vencimento em 3 dias).
  - `payMonthly(subscriptionId: string, cardToken: string): Promise<{ status: SubscriptionStatus; message?: string }>`: só `PENDING` + `MONTHLY_CARD` sem `mpPreapprovalId`; trava de tentativa com `SubscriptionEvent.dedupeKey = "attempt:<id>:<n>"` (n = tentativas + 1; conflito P2002 → `busy`); `authorized` → `activateSubscription`; recusa → mensagem de `MP_CARD_STATUS_MESSAGE` ou "Cartão recusado. Confira os dados ou use outro cartão.".
  - `activateSubscription(subscriptionId: string, now = new Date())`: idempotente (já `ACTIVE` → nada); grava as datas de `activationDates`; envia `sendWelcome` com link de acesso ao responsável (fora da transação).
  - Em `faturas.ts`: `payInvoice(invoiceId: string, method: PaymentMethodValue, card?: CardData): Promise<{ status: InvoiceStatus; paymentStatus: string | null; message?: string }>` (espelha `startPayment`: tentativas em `SubscriptionEvent`, `description: "Fatura N — Plano de Manutenção Simumed"`, `externalReference: "fatura:<invoiceId>"`, parcelas até `maxInstallments`); `applyInvoicePayment(invoiceId, payment: { id; status; statusDetail? })` (idempotente por `pay:<id>:<status>`; aprovada → `PAID`, `paidAt`; se a assinatura está `PENDING` → `activateSubscription`; se é fatura de renovação → `currentPeriodEnd` passa para o `periodEnd` da fatura e `EXPIRED` volta para `ACTIVE`).
- [ ] **Teste (falha):**
  - assinatura mensal com cartão de teste → `ACTIVE`, datas de carência e permanência gravadas, um e-mail de boas-vindas (espiar `deliverEmail`).
  - `Promise.all([payMonthly(id,"ok"), payMonthly(id,"ok")])` → uma `ACTIVE` e um `SignupError busy`; o provedor foi chamado uma vez.
  - cartão `"recusar"` → continua `PENDING`, mensagem de recusa, nova tentativa depois funciona.
  - CNPJ já ativo → `already-active`; mesma instituição com dados diferentes no formulário → endereço gravado não muda.
  - anual: cria fatura de 390000 para `essencial`; `applyInvoicePayment` aprovada duas vezes → uma ativação, um e-mail.
  - mudar o preço da faixa depois de assinar não muda `priceCents` da assinatura.
- [ ] Rodar `npm run test:integration -- tests/integration/plano-assinar.test.ts` → falha.
- [ ] Implementar.
- [ ] Rodar → passa; `npm run lint` → passa.
- [ ] Commit `feat(plano): assinatura mensal e anual`.

### Task 6: Webhook de assinatura

**Files:**
- Create: `src/lib/plano/webhook.ts`
- Modify: `src/app/api/webhooks/mercadopago/route.ts`, `src/lib/plano/emails.ts` (`sendPaymentFailed`)
- Test: `tests/integration/plano-webhook.test.ts`, `tests/unit/mp-signature.test.ts` (caso com `type=subscription_preapproval`)

**Interfaces:**
- Consumes: Task 1 (`nextSubscriptionStatus`, `addMonths`), Task 4, Task 5 (`activateSubscription`, `applyInvoicePayment`).
- Produces:
  - `applyPreapprovalUpdate(subscriptionId: string, pre: ProviderSubscription, now = new Date())`: dedupe `pre:<id>:<status>`; status por `nextSubscriptionStatus`; `PENDING → ACTIVE` chama `activateSubscription`; virou `CANCELED` → `canceledAt`, motivo "cancelada no Mercado Pago".
  - `applyAuthorizedPayment(subscriptionId: string, ap: AuthorizedPayment, now = new Date())`: dedupe `ap:<id>:<status>:<paymentStatus>`; aprovada → cria ou marca `Invoice` pelo `authorizedPaymentId` (`PAID`, valor, período `debitDate → +1 mês`) e só avança `currentPeriodStart/End` se `debitDate` for posterior ao início atual; recusada ou em nova tentativa (`recycling`) → `PAST_DUE` e `sendPaymentFailed` uma vez por cobrança.
  - Rota: depois da assinatura HMAC, `payment` com `externalReference` começando por `fatura:` → `applyInvoicePayment`; outro `payment` → fluxo atual de pedido; `subscription_preapproval` → `getSubscription` e busca por `mpPreapprovalId` ou `externalReference`; `subscription_authorized_payment` → `getAuthorizedPayment` e busca por `preapprovalId`. Assinatura não encontrada → `{ ignored: true }` (200). Erro → 500 (o MP tenta de novo).
- [ ] **Teste (falha):**
  - mesma notificação duas vezes → um evento, um e-mail.
  - cobrança aprovada chegando antes do `authorized` → assinatura `ACTIVE` e fatura paga, sem ativar duas vezes.
  - cobrança de dezembro aprovada depois da de janeiro → período continua o de janeiro.
  - `cancelled` e depois `authorized` → continua `CANCELED`.
  - cobrança recusada → `PAST_DUE` e um e-mail; a mesma cobrança aprovada depois → `ACTIVE`.
  - `payment` com `fatura:<id>` paga a fatura e não procura pedido; `payment` de pedido continua funcionando (o teste de checkout atual passa).
- [ ] Rodar os testes → falham.
- [ ] Implementar.
- [ ] Rodar `npm run test:integration && npx vitest run && npm run lint` → passa.
- [ ] Commit `feat(plano): webhook de assinatura e faturas`.

### Task 7: Páginas de venda e assinatura

**Files:**
- Create: `src/app/(site)/plano-de-manutencao/page.tsx`, `.../assinar/page.tsx`, `.../termos/page.tsx`, `.../pronto/page.tsx`, `src/components/plano/SignupForm.tsx`, `src/components/plano/InvoicePay.tsx`, `src/lib/plano/actions.ts`, `src/app/api/plano/assinar/route.ts`, `src/app/api/plano/fatura/route.ts`
- Modify: `src/components/site/Header.tsx`, `src/components/site/MobileNav.tsx`, `src/components/site/Footer.tsx`, `src/app/(site)/manutencao/page.tsx`, `src/app/sitemap.ts`, `src/app/robots.ts`, `src/lib/security/csp.ts`, `next.config.ts`, `src/lib/quotes/schema.ts`, `src/lib/email/templates.ts` (`QUOTE_TYPE_LABEL`), `src/app/api/dev/fake-pay/route.ts`
- Test: `tests/unit/quote-schema.test.ts` (estender), `tests/e2e/plano.spec.ts` (primeira parte)

**Interfaces:**
- Consumes: Task 5 (`startSignup`, `payMonthly`, `payInvoice`), `CardForm` existente.
- Produces:
  - `/plano-de-manutencao`: faixas do banco (`active`, por `position`), incluso / não incluso, regras (carência, permanência, frete, região de `serviceRegionLabel`), perguntas frequentes, "Assinar" (`/assinar?faixa=<slug>`) e "Pedir proposta" (formulário existente com `type=MAINTENANCE_PLAN`). Sem `paymentsConfigured()` → só "Pedir proposta". Acima de 40 equipamentos → "Pedir proposta".
  - `POST /api/plano/assinar` (`{ step: "dados", ...signup }` → `startSignup`; `{ step: "cartao", subscriptionId, accessToken, token }` → `payMonthly`), conferindo `accessToken`; limite `signup:<ip>` 5 em 10 min.
  - `POST /api/plano/fatura` (`{ invoiceId, accessToken, method, card? }`) → `payInvoice`; aceita o `accessToken` da assinatura **ou** sessão da escola da mesma instituição.
  - `SignupForm`: passos dados → faixa e cobrança → termos (caixa obrigatória com link para `/termos`, mostra a versão) → pagamento (mensal: `CardForm` com `maxInstallments={1}` e valor mensal; anual: `InvoicePay` com Pix, boleto ou cartão). Botão desabilitado enquanto envia.
  - `/pronto?a=<subscriptionId>&t=<accessToken>`: situação; fatura anual pendente mostra Pix/boleto e atualiza sozinha (como `OrderLive`).
  - `/termos`: texto das regras do desenho com a versão `planTermsVersion` (o dono revisa antes do lançamento).
  - CSP de pagamento também em `/plano-de-manutencao/assinar`, `/plano-de-manutencao/pronto` e `/area-da-escola/pagamentos`: exportar de `csp.ts` `PAYMENT_PATH_PREFIXES` e montar as regras de cabeçalho do `next.config.ts` a partir dela (uma CSP por página).
  - `robots.ts` bloqueia `/area-da-escola`; `sitemap.ts` inclui `/plano-de-manutencao` e `/termos`.
  - Menu: "Plano de manutenção" e, no topo, "Área da escola". `/manutencao` ganha um bloco que leva ao plano.
  - `fake-pay` aceita também `{ invoiceId, t }` (mesma trava de desenvolvimento).
- [ ] **Teste (falha):** `quote-schema` aceita `MAINTENANCE_PLAN`. E2E `plano.spec.ts` → "assina o Essencial mensal com cartão de teste": preenche dados com CNPJ válido de teste, aceita termos, paga, vê "Assinatura ativa"; e "cabeçalho CSP": `/plano-de-manutencao/assinar` tem `https:` em `script-src`, `/plano-de-manutencao` não tem.
- [ ] Rodar `npx vitest run tests/unit/quote-schema.test.ts` e `npm run test:e2e -- tests/e2e/plano.spec.ts --trace off` → falham.
- [ ] Implementar.
- [ ] Rodar → passam; `npm run lint && npx vitest run` → passa.
- [ ] Commit `feat(plano): página de venda e assinatura pelo site`.

### Task 8: Área da escola — início, equipamentos e equipe

**Files:**
- Create: `src/lib/escola/queries.ts`, `src/lib/escola/actions.ts`, `src/app/(escola)/area-da-escola/page.tsx`, `.../equipamentos/page.tsx`, `.../equipamentos/[id]/page.tsx`, `.../equipe/page.tsx`, `src/components/escola/*`
- Modify: `src/app/(escola)/layout.tsx` (menu da área, sair)
- Test: `tests/integration/escola-isolamento.test.ts`

**Interfaces:**
- Consumes: Task 2 (`requireSchool`, `requireSchoolOwner`), Task 1 (`equipmentLimitReached`, `revisionsDue`, `yearSavingsCents`), Task 3 (`createLoginToken`, `sendLoginLink`).
- Produces (toda função recebe `institutionId` como primeiro parâmetro e filtra por ele):
  - `getCurrentSubscription(institutionId)` → a mais recente que não seja `PENDING`, ou null.
  - `getOverview(institutionId, now)` → `{ subscription, nextRevision: Date | null, openTickets: number, yearSavingsCents, equipmentCount, equipmentLimit }`.
  - `listEquipment(institutionId, { archived?: boolean })`, `getEquipment(institutionId, id)` → `null` se for de outra instituição (com atendimentos em ordem de data).
  - Ações (`"use server"`, cada uma chama `requireSchool()` e usa só o `institutionId` da sessão): `addEquipmentAction(fd)` (recusa acima do limite: "Sua faixa cobre até N equipamentos. Arquive um ou fale conosco para mudar de faixa."), `updateEquipmentAction(id, fd)`, `archiveEquipmentAction(id)`, `inviteMemberAction(fd)` (só `OWNER`; cria `MEMBER` e manda link), `removeMemberAction(userId)` (só `OWNER`; não remove a si mesmo; `removedAt` e `sessionVersion + 1`), `logoutSchoolAction()`.
  - Assinatura `EXPIRED` ou `CANCELED`: tudo vira só leitura (ações recusam com "Plano vencido: a área está só para consulta.").
- [ ] **Teste (falha):** duas instituições A e B; com a sessão simulada de A: `getEquipment(A, equipamentoDeB)` → null; `updateEquipmentAction(equipamentoDeB, …)` → erro "não encontrado" e B igual; `removeMemberAction(usuarioDeB)` → erro e B intacto; sexto equipamento no Essencial → recusado; arquivar libera vaga; usuário removido perde a sessão (versão nova).
  - Para simular a sessão nos testes de ação, `requireSchool` lê o cookie via `next/headers`: mockar `@/lib/escola/session` com `vi.mock` devolvendo a sessão da instituição A.
- [ ] Rodar `npm run test:integration -- tests/integration/escola-isolamento.test.ts` → falha.
- [ ] Implementar consultas, ações e páginas (início com situação do plano, próxima revisão, chamados abertos e "economia no ano").
- [ ] Rodar → passa; `npm run lint` → passa.
- [ ] Commit `feat(escola): início, equipamentos e equipe`.

### Task 9: Chamados com fotos privadas

**Files:**
- Modify: `src/lib/storage/index.ts`, `src/lib/plano/emails.ts` (`sendTicketOpened`, `sendTicketUpdated`)
- Create: `src/lib/escola/chamados.ts`, `src/app/api/chamados/foto/[key]/route.ts`, `src/app/(escola)/area-da-escola/chamados/page.tsx`, `.../chamados/novo/page.tsx`, `.../chamados/[numero]/page.tsx`
- Test: `tests/integration/chamados.test.ts`, `tests/unit/fotos-tamanho.test.ts` (estender, se couber ali)

**Interfaces:**
- Consumes: Task 1 (`coverage`), Task 8 (padrão de ações).
- Produces:
  - `saveTicketPhoto(file: File): Promise<string>` → chave `chamado-<32 hex>.webp`. Confere tamanho (≤ 5 MB) e o **conteúdo** com `sharp(...).metadata()` (`jpeg`, `png` ou `webp`); converte para WebP como as fotos de produto. Netlify: store **separado** `"chamados"` (não o `"fotos"` público); desenvolvimento: `data/uploads-privados/` (no `.gitignore`), nunca em `public/`.
  - `readTicketPhoto(key: string): Promise<ArrayBuffer | null>`.
  - `GET /api/chamados/foto/[key]`: chave no formato `^chamado-[0-9a-f]{32}\.webp$`; entrega se houver sessão de admin, ou sessão da escola cuja instituição tem uma `TicketMessage` não interna com essa chave; senão 404. `cache-control: private, no-store`.
  - `openTicket(institutionId, userId, input: { type; equipmentId?; title; description; photos: File[] }, now)`: exige `coverage().canOpenTickets`; equipamento tem de ser da instituição; no máximo 3 fotos; grava `inGracePeriod = !correctiveCovered && type === "CORRECTIVE"`; cria a primeira mensagem; e-mails para a escola e para `storeNotifyAddress`.
  - `addSchoolMessage(institutionId, userId, ticketNumber, body, photos)`; a escola nunca vê mensagens `internal`.
  - `listTickets(institutionId, { open?: boolean })` e `getTicket(institutionId, number)` → `null` se for de outra instituição; mensagens sem as internas.
  - Páginas: lista com situação, novo chamado (aviso de carência quando for o caso: "Em carência até DD/MM: o reparo será orçado à parte, com o desconto do plano."), conversa com fotos.
- [ ] **Teste (falha):** PDF com extensão `.jpg` e tipo `image/jpeg` → recusado; 6 MB → recusado; 4 fotos → recusado; chamado com equipamento de outra instituição → recusado; escola B pedindo foto de chamado de A pela rota → 404; mensagem interna não aparece em `getTicket` da escola; chamado corretivo na carência → `inGracePeriod = true`; assinatura `EXPIRED` → não abre chamado.
- [ ] Rodar `npm run test:integration -- tests/integration/chamados.test.ts` → falha.
- [ ] Implementar.
- [ ] Rodar → passa; `npm run lint` → passa.
- [ ] Commit `feat(escola): chamados com fotos privadas`.

### Task 10: Pagamentos, troca de cartão e cancelamento

**Files:**
- Create: `src/app/(escola)/area-da-escola/pagamentos/page.tsx`, `src/lib/escola/pagamentos.ts`
- Test: `tests/integration/escola-pagamentos.test.ts`

**Interfaces:**
- Consumes: Task 1 (`canCancel`), Task 4 (`cancelSubscription`, `updateSubscriptionCard`), Task 5 (`payInvoice`), Task 7 (`InvoicePay`, `CardForm`).
- Produces:
  - `listInvoices(institutionId)` (só da instituição; recibo = fatura paga com data e forma).
  - `cancelSubscriptionAction()` (só `OWNER`, regra `canCancel`; chama o provedor e grava `CANCELED`, `canceledAt`, motivo "cancelada pela escola"). O botão só aparece quando `canCancel` dá ok; antes disso a página mostra "Cancelamento disponível a partir de DD/MM/AAAA".
  - `updateCardAction(token)` (só `OWNER`, só mensal ativo ou em atraso).
  - Página: faturas (abertas com "Pagar" por Pix, boleto ou cartão), cartão do mensal (trocar), situação e cancelamento.
- [ ] **Teste (falha):** `MEMBER` não cancela; `OWNER` antes da permanência → recusado e provedor não chamado; depois → `CANCELED` e provedor chamado uma vez; escola B não lista nem paga fatura de A (`/api/plano/fatura` com sessão de B → 404).
- [ ] Rodar → falha. Implementar. Rodar → passa; `npm run lint`.
- [ ] Commit `feat(escola): pagamentos e cancelamento`.

### Task 11: Painel do dono

**Files:**
- Create: `src/app/admin/(painel)/assinaturas/page.tsx`, `.../assinaturas/[id]/page.tsx`, `.../assinaturas/nova/page.tsx`, `.../chamados/page.tsx`, `.../chamados/[numero]/page.tsx`, `src/lib/plano/admin-actions.ts`, `src/lib/plano/pendencias.ts`
- Modify: `src/app/admin/(painel)/layout.tsx` (itens "Assinaturas" e "Chamados" com contadores), `src/app/admin/(painel)/page.tsx` (cartões de pendências), `src/app/admin/(painel)/configuracoes/page.tsx` e `src/app/admin/actions.ts` (faixas, região, carência, permanência, versão do termo), `src/lib/plano/emails.ts` (`sendRevisionScheduled`)
- Test: `tests/integration/plano-admin.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 5, 8, 9.
- Produces:
  - `getPendingCounts(now: Date): Promise<{ ticketsWithoutResponse: number; revisionsToSchedule: number; pastDue: number; invoicesWithoutNf: number }>` (sem resposta = sem `firstResponseAt` e criado antes de `addBusinessDays(criação, 1)` < now; revisões = soma de `revisionsDue` das ativas descontando preventivas feitas ou agendadas no ano do contrato).
  - Ações (todas com `requireAdmin()`): `createInvoicedSubscriptionAction(fd)` (instituição + responsável + `INVOICED ACTIVE` + fatura `OPEN` do ano; manda boas-vindas), `markInvoicePaidAction(invoiceId, method)`, `toggleInvoiceNfAction(invoiceId)`, `changeTierAction(subscriptionId, tierId)` (atualiza o retrato da faixa; registra evento), `adminCancelSubscriptionAction(subscriptionId, reason)` (mensal: cancela no provedor também), `staffMessageAction(ticketNumber, fd)` (`internal` opcional; primeira resposta não interna grava `firstResponseAt`; manda `sendTicketUpdated` se não for interna), `setTicketStatusAction(ticketNumber, status)` (respeita `canTransition`; `DONE` grava `closedAt`), `scheduleTicketAction(ticketNumber, date)` (status `SCHEDULED`; preventiva manda `sendRevisionScheduled`), `schedulePreventiveAction(subscriptionId, date)` (cria chamado `PREVENTIVE` já `SCHEDULED` para a instituição e manda `sendRevisionScheduled`; é a "próxima revisão" que a escola vê no início), `addServiceRecordAction(equipmentId, ticketNumber | null, fd)` (peças validadas: inteiros ≥ 0 e `discountedCents ≤ fullCents`), `savePlanTiersAction(fd)`.
- [ ] **Teste (falha):** chamado aberto sexta às 10h sem resposta: segunda às 9h não conta, segunda às 11h conta (1 dia útil = mesmo horário do dia útil seguinte); chamado com `firstResponseAt` não conta; `setTicketStatusAction` de `DONE` para `OPEN` → recusado; faturado criado pelo painel nasce `ACTIVE` com fatura aberta; atendimento com peça de desconto maior que o valor cheio → recusado; atendimento aparece no histórico do equipamento e na "economia no ano".
- [ ] Rodar → falha. Implementar (páginas no padrão de `/admin/pedidos` e `/admin/orcamentos`). Rodar → passa; `npm run lint`.
- [ ] Commit `feat(painel): assinaturas, chamados e pendências`.

### Task 12: Rotina diária

**Files:**
- Create: `src/lib/plano/rotina.ts`, `src/app/api/interno/rotina/route.ts`, `netlify/functions/rotina-diaria.mts`
- Modify: `src/lib/plano/emails.ts` (`sendRenewalInvoice`, `sendRoutineSummary`), `.env.example` (`ROTINA_SECRET=`)
- Test: `tests/integration/rotina.test.ts`

**Interfaces:**
- Consumes: Task 1 (`annualRenewalStep`, `revisionsDue`), Task 5 (`faturas`), Task 11 (`getPendingCounts`).
- Produces:
  - `runDailyRoutine(now = new Date()): Promise<{ pendingCanceled: number; renewalInvoices: number; reminders: number; expired: number }>`: cancela `PENDING` com mais de 7 dias; para cada anual ou faturado ativo aplica `annualRenewalStep` (fatura de renovação com período seguinte e vencimento no fim do atual; e-mails com dedupe `renewal-invoice:<sub>:<periodEnd>` e `renewal-reminder:<sub>:<periodEnd>`; `EXPIRED` sem fatura paga); manda ao dono um resumo com `getPendingCounts` quando houver algo. Rodar duas vezes no mesmo dia não repete nada.
  - `POST /api/interno/rotina`: sem `ROTINA_SECRET` configurado → 404; cabeçalho `authorization: Bearer <segredo>` comparado com `timingSafeEqual`; senão 401.
  - `netlify/functions/rotina-diaria.mts`: `export default async () => fetch(\`${process.env.URL}/api/interno/rotina\`, { method: "POST", headers: { authorization: \`Bearer ${process.env.ROTINA_SECRET}\` } })` e `export const config = { schedule: "0 10 * * *" }` (07h de Brasília).
- [ ] **Teste (falha):** anual com fim em 30 dias → uma fatura e um e-mail, e de novo no mesmo dia → nada novo; 7 dias antes → lembrete uma vez; 16 dias depois sem pagar → `EXPIRED`; pagar a fatura de renovação depois → `ACTIVE` com o período novo; `PENDING` de 8 dias → `CANCELED`; rota sem segredo certo → 401, sem variável → 404.
- [ ] Rodar → falha. Implementar. Rodar → passa; `npm run lint`.
- [ ] Commit `feat(plano): rotina diária de renovação e pendências`.

### Task 13: Textos legais, ponta a ponta e documentação

**Files:**
- Modify: `src/app/(site)/privacidade/page.tsx` (seção da área da escola: usuários, equipamentos, chamados e fotos; base legal: execução de contrato; retenção enquanto durar o contrato e 5 anos depois), `docs/PUBLICACAO.md` (variável `ROTINA_SECRET`, eventos de assinatura no webhook do Mercado Pago, teste real com cartão do dono), `tests/e2e/plano.spec.ts`
- Create: `tests/e2e/helpers/link-escola.ts` (gera o link de acesso direto pelo `createLoginToken` com o `DATABASE_URL` dos testes)

**Interfaces:**
- Consumes: tudo acima.
- [ ] **Teste (falha):** `plano.spec.ts`, fluxo completo: assina o Essencial mensal → entra pela área com o link do helper (abre a página `confirmar`, clica "Entrar") → cadastra 1 equipamento → abre chamado corretivo com uma foto (`tests/fixtures/foto-teste.jpg`, criar pequena) → no painel (`admin@simumed.local`) responde, agenda e registra atendimento com peça → na área, o equipamento mostra o atendimento e a "economia no ano" é maior que zero. Mais: o link usado uma vez mostra "Link vencido ou já usado" na segunda.
- [ ] Rodar `npm run test:e2e -- --trace off` → falha no novo spec.
- [ ] Ajustar o que faltar, escrever a seção de privacidade e a documentação.
- [ ] Rodar tudo: `npm run lint && npx vitest run && npm run test:integration && npm run test:e2e -- --trace off` → tudo verde.
- [ ] Commit `docs(plano): privacidade, publicação e teste ponta a ponta`.
- [ ] Antes do push final: lista para o dono (revisar termos e privacidade; marcar eventos de assinatura no Mercado Pago; criar `ROTINA_SECRET` na Netlify sem passar pelo chat; assinatura real de teste com o próprio cartão e cancelar).
