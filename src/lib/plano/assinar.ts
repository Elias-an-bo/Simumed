import { randomBytes } from "node:crypto";
import { Prisma, type SubscriptionStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { siteUrl } from "@/lib/email/templates";
import { createLoginToken, loginLinkUrl } from "@/lib/escola/login-token";
import { getPaymentProvider } from "@/lib/payments";
import { getSettings } from "@/lib/settings";
import { sendWelcome } from "./emails";
import { SignupError } from "./erros";
import { activationDates, addMonths } from "./regras";
import type { SignupInput } from "./schema";
import { withAttempt } from "./tentativas";

export { SignupError } from "./erros";

const DECLINED = "Cartão recusado. Confira os dados ou use outro cartão.";
const DAY_MS = 86_400_000;
const AWAITING = "Estamos aguardando a confirmação do seu banco. Avisaremos por e-mail assim que o plano for ativado.";

export interface SignupResult {
  subscriptionId: string;
  accessToken: string;
  invoiceId: string | null;
}

export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

type Tx = Prisma.TransactionClient;

/**
 * Reaproveita (ou cria) a instituição pelo CNPJ e o responsável pelo e-mail, dentro da transação.
 * Serializa chamadas simultâneas da mesma instituição (FOR UPDATE). `blockStatuses`: estados de assinatura
 * que impedem um novo cadastro. Compartilhado com a criação de assinatura faturada pelo painel.
 */
export async function resolveInstitutionAndOwner(
  tx: Tx,
  inputInstitution: SignupInput["institution"],
  inputOwner: SignupInput["owner"],
  blockStatuses: SubscriptionStatus[],
) {
  let institution = await tx.institution.findUnique({ where: { cnpj: inputInstitution.cnpj } });
  if (institution) {
    // serializa cadastros simultâneos da mesma instituição (duplo clique, duas abas)
    await tx.$queryRaw`SELECT id FROM "Institution" WHERE id = ${institution.id} FOR UPDATE`;
    const live = await tx.subscription.count({ where: { institutionId: institution.id, status: { in: blockStatuses } } });
    if (live > 0) throw new SignupError("already-active", "Este CNPJ já tem um Plano de Manutenção ativo. Entre na área da escola para acessá-lo.");
  } else {
    const { name, legalName, cnpj, cep, street, streetNumber, complement, district, city, state } = inputInstitution;
    institution = await tx.institution.create({
      data: { name, legalName, cnpj, cep, street, streetNumber, complement, district, city, state, phone: inputOwner.phone },
    });
  }

  const email = inputOwner.email;
  let user = await tx.clientUser.findUnique({ where: { email } });
  if (user && user.institutionId !== institution.id) {
    throw new SignupError("email-other-institution", "Este e-mail já está cadastrado em outra instituição. Use outro e-mail.");
  }
  if (!user) {
    // Instituição com plano já iniciado (dados a proteger) não ganha um novo dono só por informar o CNPJ.
    const started = await tx.subscription.count({ where: { institutionId: institution.id, startedAt: { not: null } } });
    if (started > 0) {
      throw new SignupError("email-other-institution", "Este CNPJ já está cadastrado com outro responsável. Use o e-mail dele ou fale com a Simumed.");
    }
    user = await tx.clientUser.create({ data: { institutionId: institution.id, name: inputOwner.name, email, role: "OWNER" } });
  }
  return { institution, user };
}

/**
 * Cancela as assinaturas PENDING da instituição e as EXPIRED (com as faturas abertas de ambas): uma nova assinatura
 * as substitui, e uma fatura de renovação antiga não pode reviver um plano vencido ao lado da nova.
 * Devolve as que já existem no provedor (cancelamento depois do commit).
 */
export async function replacePendingSubscriptions(tx: Tx, institutionId: string, now: Date) {
  const old = { institutionId, status: { in: ["PENDING", "EXPIRED"] as SubscriptionStatus[] } };
  const replaced = await tx.subscription.findMany({
    where: { ...old, mpPreapprovalId: { not: null } },
    select: { id: true, mpPreapprovalId: true },
  });
  await tx.invoice.updateMany({ where: { status: "OPEN", subscription: old }, data: { status: "CANCELED" } });
  await tx.subscription.updateMany({
    where: { institutionId, status: "PENDING" },
    data: { status: "CANCELED", canceledAt: now, cancelReason: "substituída por nova tentativa" },
  });
  await tx.subscription.updateMany({
    where: { institutionId, status: "EXPIRED" },
    data: { status: "CANCELED", canceledAt: now, cancelReason: "substituída por nova assinatura" },
  });
  return replaced;
}

/** Assinaturas substituídas que já existem no provedor não podem continuar cobrando: cancela (sem falhar o cadastro). */
export async function cancelReplacedAtProvider(replaced: { id: string; mpPreapprovalId: string | null }[]) {
  for (const old of replaced) {
    try {
      await getPaymentProvider().cancelSubscription(old.mpPreapprovalId!);
    } catch (e) {
      console.error("[plano] falha ao cancelar assinatura substituída no provedor:", e instanceof Error ? e.message : "erro");
      await prisma.subscriptionEvent
        .create({ data: { subscriptionId: old.id, type: "manual-review", message: "Falha ao cancelar a assinatura no provedor após substituição; revisar manualmente para evitar cobrança" } })
        .catch(() => {});
    }
  }
}

export async function startSignup(input: SignupInput, ip: string): Promise<SignupResult> {
  const settings = await getSettings();
  const tier = await prisma.planTier.findUnique({ where: { slug: input.tierSlug } });
  if (!tier || !tier.active) throw new SignupError("tier-unavailable", "Esta faixa do plano não está disponível.");

  const run = () =>
    prisma.$transaction(async (tx) => {
      const now = new Date();
      const { institution, user } = await resolveInstitutionAndOwner(tx, input.institution, input.owner, ["ACTIVE", "PAST_DUE"]);

      const replaced = await replacePendingSubscriptions(tx, institution.id, now);

      const annual = input.billing === "ANNUAL";
      const priceCents = annual ? tier.annualCents : tier.monthlyCents;
      const sub = await tx.subscription.create({
        data: {
          accessToken: randomBytes(24).toString("hex"),
          institutionId: institution.id,
          tierId: tier.id,
          tierName: tier.name,
          priceCents,
          equipmentLimit: tier.equipmentLimit,
          revisionsPerYear: tier.revisionsPerYear,
          partsDiscountPercent: tier.partsDiscountPercent,
          billing: input.billing,
          graceDays: settings.planGraceDays,
          minMonths: settings.planMinMonths,
          termsVersion: settings.planTermsVersion,
          termsAcceptedAt: now,
          termsAcceptedById: user.id,
          termsAcceptedIp: ip,
          events: { create: { type: "created", message: "Assinatura iniciada no site" } },
        },
      });
      let invoiceId: string | null = null;
      if (annual) {
        const inv = await tx.invoice.create({
          data: { subscriptionId: sub.id, amountCents: priceCents, periodStart: now, periodEnd: addMonths(now, 12), dueAt: new Date(now.getTime() + 3 * DAY_MS) },
        });
        invoiceId = inv.id;
      }
      return { result: { subscriptionId: sub.id, accessToken: sub.accessToken, invoiceId }, replaced };
    });

  let out;
  try {
    out = await run();
  } catch (e) {
    // dois cadastros simultâneos do mesmo CNPJ/e-mail: o perdedor repete e reaproveita o que o outro criou
    if (!isUniqueViolation(e)) throw e;
    out = await run();
  }

  await cancelReplacedAtProvider(out.replaced);
  return out.result;
}

async function loadPayable(subscriptionId: string) {
  const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId }, include: { termsAcceptedBy: true } });
  if (!sub || sub.status !== "PENDING" || sub.billing !== "MONTHLY_CARD" || sub.mpPreapprovalId) {
    throw new SignupError("not-payable", "Esta assinatura não está aguardando pagamento.");
  }
  return sub;
}

/** Cobra o primeiro mês no cartão (assinatura recorrente no provedor). O token do cartão nunca é gravado nem logado. */
export async function payMonthly(subscriptionId: string, cardToken: string): Promise<{ status: SubscriptionStatus; message?: string }> {
  await loadPayable(subscriptionId);
  return withAttempt(subscriptionId, `attempt:${subscriptionId}`, async (n) => {
    const sub = await loadPayable(subscriptionId); // pode ter mudado entre a leitura e a trava
    const payerEmail = sub.termsAcceptedBy?.email;
    if (!payerEmail) throw new SignupError("not-payable", "Esta assinatura não tem responsável cadastrado.");
    const decline = async (why: string): Promise<{ value: { status: SubscriptionStatus; message?: string }; retry: boolean }> => {
      await prisma.subscriptionEvent.create({ data: { subscriptionId, type: "payment", message: why } });
      return { value: { status: "PENDING" as const, message: DECLINED }, retry: true };
    };

    let created;
    try {
      created = await getPaymentProvider().createSubscription(
        {
          subscriptionId,
          reason: `Plano de Manutenção Simumed — ${sub.tierName}`,
          amountCents: sub.priceCents,
          payerEmail,
          cardToken,
          backUrl: `${siteUrl()}/area-da-escola`,
        },
        n,
      );
    } catch (e) {
      console.error("[plano] falha ao criar assinatura no provedor:", e instanceof Error ? e.message : "erro");
      return decline("Cartão recusado ou falha ao criar a assinatura no provedor");
    }

    if (created.status === "authorized" || created.status === "pending") {
      // só grava se a assinatura continua aguardando: um novo cadastro pode tê-la substituído durante a chamada
      const { count } = await prisma.subscription.updateMany({
        where: { id: subscriptionId, status: "PENDING", mpPreapprovalId: null },
        data: { mpPreapprovalId: created.id },
      });
      if (count !== 1) {
        // O webhook pode ter ligado esta mesma preapproval antes: então ela não é órfã.
        const cur = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
        if (cur.mpPreapprovalId === created.id) {
          if (created.status === "authorized") {
            const r = await activateSubscription(subscriptionId);
            return { value: { status: r.status }, retry: false };
          }
          return { value: { status: cur.status, ...(cur.status === "PENDING" ? { message: AWAITING } : {}) }, retry: false };
        }
        try {
          await getPaymentProvider().cancelSubscription(created.id);
        } catch (e) {
          console.error("[plano] falha ao cancelar assinatura órfã no provedor:", e instanceof Error ? e.message : "erro");
          await prisma.subscriptionEvent.create({ data: { subscriptionId, type: "manual-review", message: `Assinatura ${created.id} criada no provedor após substituição e não cancelada; revisar manualmente para evitar cobrança` } });
        }
        await prisma.subscriptionEvent.create({ data: { subscriptionId, type: "payment", message: `Assinatura ${created.id} criada no provedor depois que esta foi substituída; cancelada no provedor` } });
        return { value: { status: cur.status, message: "Esta assinatura foi substituída por uma nova tentativa. Reinicie a assinatura." }, retry: false };
      }
      if (created.status === "authorized") {
        const r = await activateSubscription(subscriptionId);
        return { value: { status: r.status }, retry: false };
      }
      await prisma.subscriptionEvent.create({ data: { subscriptionId, type: "payment", message: "Assinatura criada no provedor; aguardando confirmação" } });
      return { value: { status: "PENDING" as const, message: AWAITING }, retry: false };
    }
    return decline(`Cartão recusado (${created.status})`);
  });
}

/**
 * Ativa a assinatura aguardando pagamento. Idempotente e seguro sob concorrência:
 * só quem vira PENDING → ACTIVE envia o e-mail de boas-vindas (fora de transação).
 */
export async function activateSubscription(subscriptionId: string, now = new Date()): Promise<{ activated: boolean; status: SubscriptionStatus }> {
  const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId } });
  if (!sub) return { activated: false, status: "CANCELED" };
  if (sub.status !== "PENDING") return { activated: false, status: sub.status };
  const { count } = await prisma.subscription.updateMany({
    where: { id: subscriptionId, status: "PENDING" },
    data: { status: "ACTIVE", ...activationDates(now, { billing: sub.billing, graceDays: sub.graceDays, minMonths: sub.minMonths }) },
  });
  if (count !== 1) {
    const cur = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    return { activated: false, status: cur.status };
  }
  await prisma.subscriptionEvent.create({ data: { subscriptionId, type: "status", message: "Plano ativado" } });

  try {
    const user =
      (sub.termsAcceptedById && (await prisma.clientUser.findFirst({ where: { id: sub.termsAcceptedById, removedAt: null } }))) ||
      (await prisma.clientUser.findFirst({ where: { institutionId: sub.institutionId, role: "OWNER", removedAt: null }, orderBy: { createdAt: "asc" } }));
    if (user) {
      const token = await createLoginToken(user.id, now);
      await sendWelcome(user.email, user.name, sub.tierName, loginLinkUrl(token));
    }
  } catch (e) {
    console.error("[plano] falha ao enviar boas-vindas:", e instanceof Error ? e.message : "erro");
  }
  return { activated: true, status: "ACTIVE" };
}
