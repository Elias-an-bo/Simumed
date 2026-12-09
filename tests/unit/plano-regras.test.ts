import { describe, expect, it } from "vitest";
import {
  activationDates,
  addBusinessDays,
  addMonths,
  annualRenewalStep,
  canCancel,
  canTransition,
  coverage,
  equipmentLimitReached,
  nextSubscriptionStatus,
  revisionsDue,
  yearSavingsCents,
} from "@/lib/plano/regras";

const DAY = 86_400_000;
const d = (s: string) => new Date(`${s}T12:00:00Z`);
const iso = (x: Date | null) => x?.toISOString().slice(0, 10);
const daysFrom = (base: Date, n: number) => new Date(base.getTime() + n * DAY);

describe("datas", () => {
  it("addMonths limita ao fim do mês", () => {
    expect(iso(addMonths(d("2027-01-31"), 1))).toBe("2027-02-28");
    expect(iso(addMonths(d("2028-01-31"), 1))).toBe("2028-02-29");
    expect(iso(addMonths(d("2027-01-10"), 12))).toBe("2028-01-10");
  });
  it("addBusinessDays pula fim de semana", () => {
    expect(iso(addBusinessDays(d("2026-12-18"), 1))).toBe("2026-12-21");
    expect(iso(addBusinessDays(d("2026-12-16"), 1))).toBe("2026-12-17");
  });
});

describe("activationDates", () => {
  const now = d("2027-01-10");
  it("mensal", () => {
    const r = activationDates(now, { billing: "MONTHLY_CARD", graceDays: 30, minMonths: 6 });
    expect(iso(r.currentPeriodEnd)).toBe("2027-02-10");
    expect(iso(r.graceEndsAt)).toBe("2027-02-09");
    expect(iso(r.minTermEndsAt)).toBe("2027-07-10");
    expect(r.startedAt).toEqual(now);
    expect(r.currentPeriodStart).toEqual(now);
  });
  it("anual", () => {
    const r = activationDates(now, { billing: "ANNUAL", graceDays: 30, minMonths: 6 });
    expect(iso(r.currentPeriodEnd)).toBe("2028-01-10");
    expect(r.minTermEndsAt).toBeNull();
  });
  it("faturado vale 12 meses", () => {
    const r = activationDates(now, { billing: "INVOICED", graceDays: 30, minMonths: 6 });
    expect(iso(r.currentPeriodEnd)).toBe("2028-01-10");
    expect(r.minTermEndsAt).toBeNull();
  });
});

describe("coverage", () => {
  const now = d("2027-03-01");
  it("dentro da carência não cobre corretiva", () => {
    expect(coverage({ status: "ACTIVE", graceEndsAt: daysFrom(now, 1) }, now)).toEqual({ canOpenTickets: true, correctiveCovered: false });
  });
  it("depois da carência cobre", () => {
    expect(coverage({ status: "ACTIVE", graceEndsAt: daysFrom(now, -1) }, now)).toEqual({ canOpenTickets: true, correctiveCovered: true });
  });
  it("vencida e pendente não abrem", () => {
    expect(coverage({ status: "EXPIRED", graceEndsAt: null }, now).canOpenTickets).toBe(false);
    expect(coverage({ status: "PENDING", graceEndsAt: null }, now).canOpenTickets).toBe(false);
    expect(coverage({ status: "CANCELED", graceEndsAt: null }, now).canOpenTickets).toBe(false);
  });
  it("em atraso abre", () => {
    expect(coverage({ status: "PAST_DUE", graceEndsAt: daysFrom(now, -5) }, now).canOpenTickets).toBe(true);
  });
});

describe("canCancel", () => {
  const now = d("2027-03-01");
  it("membro não cancela", () => {
    expect(canCancel({ billing: "MONTHLY_CARD", status: "ACTIVE", minTermEndsAt: null }, "MEMBER", now).ok).toBe(false);
  });
  it("antes da permanência, cita a data", () => {
    const r = canCancel({ billing: "MONTHLY_CARD", status: "ACTIVE", minTermEndsAt: d("2027-07-10") }, "OWNER", now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("10/07/2027");
  });
  it("depois da permanência, ok", () => {
    expect(canCancel({ billing: "MONTHLY_CARD", status: "ACTIVE", minTermEndsAt: d("2027-02-01") }, "OWNER", now)).toEqual({ ok: true });
  });
  it("a data da permanência sai no horário de São Paulo", () => {
    const r = canCancel({ billing: "MONTHLY_CARD", status: "ACTIVE", minTermEndsAt: new Date("2027-06-10T01:00:00Z") }, "OWNER", now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("09/06/2027");
  });
  it("anual não cancela", () => {
    expect(canCancel({ billing: "ANNUAL", status: "ACTIVE", minTermEndsAt: null }, "OWNER", now).ok).toBe(false);
  });
  it("já cancelada não cancela de novo", () => {
    expect(canCancel({ billing: "MONTHLY_CARD", status: "CANCELED", minTermEndsAt: null }, "OWNER", now).ok).toBe(false);
  });
});

describe("limite e transições", () => {
  it("equipmentLimitReached", () => {
    expect(equipmentLimitReached(5, 5)).toBe(true);
    expect(equipmentLimitReached(4, 5)).toBe(false);
  });
  it("canTransition", () => {
    expect(canTransition("DONE", "OPEN")).toBe(false);
    expect(canTransition("CANCELED", "DONE")).toBe(false);
    expect(canTransition("OPEN", "SCHEDULED")).toBe(true);
    expect(canTransition("IN_REPAIR", "DONE")).toBe(true);
    expect(canTransition("OPEN", "OPEN")).toBe(false);
  });
});

describe("annualRenewalStep", () => {
  const end = d("2028-01-10");
  const sub = (billing: "ANNUAL" | "INVOICED" | "MONTHLY_CARD", status: "ACTIVE" | "EXPIRED" | "CANCELED" | "PAST_DUE" = "ACTIVE") => ({ billing, status, currentPeriodEnd: end });
  it("cria a fatura 30 dias antes", () => {
    expect(annualRenewalStep(sub("ANNUAL"), false, daysFrom(end, -30))).toBe("create-invoice");
    expect(annualRenewalStep(sub("ANNUAL"), false, daysFrom(end, -31))).toBeNull();
    expect(annualRenewalStep(sub("INVOICED"), false, daysFrom(end, -10))).toBe("create-invoice");
  });
  it("lembra 7 dias antes se há fatura aberta", () => {
    expect(annualRenewalStep(sub("ANNUAL"), true, daysFrom(end, -7))).toBe("remind");
    expect(annualRenewalStep(sub("INVOICED"), true, daysFrom(end, -3))).toBe("remind");
    expect(annualRenewalStep(sub("ANNUAL"), true, daysFrom(end, -8))).toBeNull();
  });
  it("vence 15 dias depois do fim, só o anual", () => {
    expect(annualRenewalStep(sub("ANNUAL"), true, daysFrom(end, 16))).toBe("expire");
    expect(annualRenewalStep(sub("ANNUAL"), true, daysFrom(end, 10))).toBeNull();
    expect(annualRenewalStep(sub("INVOICED"), true, daysFrom(end, 16))).toBeNull();
    expect(annualRenewalStep(sub("ANNUAL", "EXPIRED"), true, daysFrom(end, 16))).toBeNull();
    expect(annualRenewalStep(sub("ANNUAL", "CANCELED"), true, daysFrom(end, 16))).toBeNull();
  });
  it("mensal nunca", () => {
    expect(annualRenewalStep(sub("MONTHLY_CARD"), false, daysFrom(end, -10))).toBeNull();
    expect(annualRenewalStep(sub("MONTHLY_CARD"), true, daysFrom(end, 20))).toBeNull();
  });
  it("sem fim de período, nada", () => {
    expect(annualRenewalStep({ billing: "ANNUAL", status: "ACTIVE", currentPeriodEnd: null }, false, end)).toBeNull();
  });
});

describe("nextSubscriptionStatus", () => {
  const pre = (status: string) => ({ kind: "preapproval", status }) as const;
  const charge = (approved: boolean) => ({ kind: "charge", approved }) as const;
  it("transições", () => {
    expect(nextSubscriptionStatus("PENDING", pre("authorized"))).toBe("ACTIVE");
    expect(nextSubscriptionStatus("CANCELED", pre("authorized"))).toBe("CANCELED");
    expect(nextSubscriptionStatus("PAST_DUE", pre("authorized"))).toBe("PAST_DUE");
    expect(nextSubscriptionStatus("ACTIVE", pre("authorized"))).toBe("ACTIVE");
    expect(nextSubscriptionStatus("ACTIVE", charge(false))).toBe("PAST_DUE");
    expect(nextSubscriptionStatus("PAST_DUE", charge(true))).toBe("ACTIVE");
    expect(nextSubscriptionStatus("ACTIVE", pre("cancelled"))).toBe("CANCELED");
    expect(nextSubscriptionStatus("ACTIVE", pre("canceled"))).toBe("CANCELED");
    expect(nextSubscriptionStatus("PENDING", pre("canceled"))).toBe("CANCELED");
    expect(nextSubscriptionStatus("ACTIVE", pre("paused"))).toBe("PAST_DUE");
    expect(nextSubscriptionStatus("EXPIRED", charge(true))).toBe("EXPIRED");
    expect(nextSubscriptionStatus("PENDING", charge(true))).toBe("ACTIVE");
    expect(nextSubscriptionStatus("PENDING", charge(false))).toBe("PENDING");
    expect(nextSubscriptionStatus("ACTIVE", pre("pending"))).toBe("ACTIVE");
  });
});

describe("revisionsDue", () => {
  const now = d("2027-06-01");
  const sub = (startedAt: Date) => ({ startedAt, revisionsPerYear: 2 });
  it("nada antes de 30 dias", () => {
    expect(revisionsDue(sub(daysFrom(now, -20)), 0, now)).toBe(0);
  });
  it("1 a partir de 30 dias", () => {
    expect(revisionsDue(sub(daysFrom(now, -40)), 0, now)).toBe(1);
  });
  it("2 a partir de 6 meses", () => {
    expect(revisionsDue(sub(d("2026-11-01")), 1, now)).toBe(1);
    expect(revisionsDue(sub(d("2026-11-01")), 2, now)).toBe(0);
  });
  it("ano do contrato recomeça no aniversário", () => {
    expect(revisionsDue(sub(d("2026-05-22")), 0, now)).toBe(0); // 12 meses e 10 dias
    expect(revisionsDue(sub(d("2026-04-26")), 0, now)).toBe(1); // 13 meses e 5 dias
  });
  it("respeita revisionsPerYear", () => {
    expect(revisionsDue({ startedAt: d("2026-11-01"), revisionsPerYear: 1 }, 0, now)).toBe(1);
  });
});

describe("yearSavingsCents", () => {
  it("soma mão de obra de referência e desconto em peças", () => {
    expect(yearSavingsCents([{ laborReferenceCents: 25000, parts: [{ fullCents: 10000, discountedCents: 8500 }] }])).toBe(26500);
    expect(yearSavingsCents([])).toBe(0);
  });
});
