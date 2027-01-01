import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { applyBps, roundHalfAway } from "./money.js";

export type FinanceCohort = {
  id: string;
  startMonth: number;
  customers: number;
  trialMonths: number;
  priceMinor: number;
};

export type FinanceAssumptions = {
  currency: string;
  months: number;
  openingCashMinor: number | null;
  officeCutBps: number;
  salaryMinorPerMonth: number;
  subscriptionCostsMinorPerMonth: number;
  otherCostsMinorPerMonth: number;
  churnBps: number;
  cohorts: FinanceCohort[];
};

export type MonthlyRow = {
  month: number;
  payingCustomers: number;
  revenueMinor: number;
  officeCutMinor: number;
  retainedMinor: number;
  salaryMinor: number;
  subscriptionsMinor: number;
  otherCostsMinor: number;
  netMinor: number;
  cashInMinor: number;
  cashOutMinor: number;
  closingCashMinor: number | null;
};

export type FinanceResults = {
  currency: string;
  cashBasis: true;
  months: MonthlyRow[];
  totals: {
    revenueMinor: number;
    officeCutMinor: number;
    netMinor: number;
  };
  warnings: string[];
  breakEvenMonth: number | null;
  runwayMonths: number | null;
};

export function parseAssumptions(input: unknown): FinanceAssumptions {
  if (!input || typeof input !== "object") throw new StudioError("invalid_model", "model.json is required.");
  const raw = input as Record<string, unknown>;
  const months = Number(raw.months ?? 12);
  if (!Number.isInteger(months) || months < 1 || months > STUDIO_LIMITS.maxProjectionMonths) {
    throw new StudioError("invalid_model", "Months must be between 1 and 120.");
  }
  const opening = raw.openingCashMinor;
  const openingCashMinor = opening === null || opening === undefined ? null : Number(opening);
  if (openingCashMinor !== null && (!Number.isInteger(openingCashMinor) || openingCashMinor < 0)) {
    throw new StudioError("invalid_model", "Opening cash must be a non-negative integer or null.");
  }
  const officeCutBps = Number(raw.officeCutBps ?? 0);
  const churnBps = Number(raw.churnBps ?? 0);
  if (!Number.isInteger(officeCutBps) || officeCutBps < 0 || officeCutBps > 10_000) {
    throw new StudioError("invalid_model", "Office cut must be basis points 0–10000.");
  }
  if (!Number.isInteger(churnBps) || churnBps < 0 || churnBps > 10_000) {
    throw new StudioError("invalid_model", "Churn must be basis points 0–10000.");
  }
  const cohortsRaw = Array.isArray(raw.cohorts) ? raw.cohorts : [];
  if (cohortsRaw.length > STUDIO_LIMITS.maxTiers) throw new StudioError("too_many_tiers", "Too many cohorts.");
  const cohorts: FinanceCohort[] = cohortsRaw.map((item, index) => {
    const c = item as Record<string, unknown>;
    const startMonth = Number(c.startMonth ?? 1);
    const customers = Number(c.customers ?? 0);
    const trialMonths = Number(c.trialMonths ?? 0);
    const priceMinor = Number(c.priceMinor ?? 0);
    if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > months) {
      throw new StudioError("invalid_model", `Cohort ${index} startMonth is invalid.`);
    }
    if (!Number.isInteger(customers) || customers < 0 || customers > 1_000_000) {
      throw new StudioError("invalid_model", `Cohort ${index} customers is invalid.`);
    }
    if (!Number.isInteger(trialMonths) || trialMonths < 0 || trialMonths > 24) {
      throw new StudioError("invalid_model", `Cohort ${index} trialMonths is invalid.`);
    }
    if (!Number.isInteger(priceMinor) || priceMinor < 0) {
      throw new StudioError("invalid_model", `Cohort ${index} price is invalid.`);
    }
    return {
      id: String(c.id ?? `c${index + 1}`).slice(0, 40),
      startMonth,
      customers,
      trialMonths,
      priceMinor,
    };
  });
  return {
    currency: String(raw.currency ?? "EGP").slice(0, 8).toUpperCase(),
    months,
    openingCashMinor,
    officeCutBps,
    salaryMinorPerMonth: Number(raw.salaryMinorPerMonth ?? 0) || 0,
    subscriptionCostsMinorPerMonth: Number(raw.subscriptionCostsMinorPerMonth ?? 0) || 0,
    otherCostsMinorPerMonth: Number(raw.otherCostsMinorPerMonth ?? 0) || 0,
    churnBps,
    cohorts,
  };
}

/**
 * Cohort timing: a customer acquired in month N is free during months
 * N .. N+trialMonths-1 and is first billed in month N+trialMonths.
 * Churn is applied at the start of each billed month (they do not pay that month).
 * Remaining customers = round-half-away(previousPaying * (1 - churn)).
 */
export function runProjection(assumptions: FinanceAssumptions): FinanceResults {
  const warnings: string[] = [];
  if (assumptions.openingCashMinor === null) warnings.push("opening_cash_required");

  type Live = { remaining: number; firstBillMonth: number; priceMinor: number };
  const live: Live[] = assumptions.cohorts.map((c) => ({
    remaining: c.customers,
    firstBillMonth: c.startMonth + c.trialMonths,
    priceMinor: c.priceMinor,
  }));

  const months: MonthlyRow[] = [];
  let cash = assumptions.openingCashMinor;
  let breakEvenMonth: number | null = null;
  let firstNegative: number | null = null;

  for (let month = 1; month <= assumptions.months; month++) {
    let paying = 0;
    let revenue = 0;
    for (const cohort of live) {
      if (month < cohort.firstBillMonth) continue;
      if (month > cohort.firstBillMonth && assumptions.churnBps > 0) {
        const churned = Math.min(cohort.remaining, roundHalfAway((cohort.remaining * assumptions.churnBps) / 10_000));
        cohort.remaining -= churned;
      }
      paying += cohort.remaining;
      revenue += cohort.remaining * cohort.priceMinor;
    }
    const officeCutMinor = applyBps(revenue, assumptions.officeCutBps);
    const retainedMinor = revenue - officeCutMinor;
    const salaryMinor = assumptions.salaryMinorPerMonth;
    const subscriptionsMinor = assumptions.subscriptionCostsMinorPerMonth;
    const otherCostsMinor = assumptions.otherCostsMinorPerMonth;
    const cashInMinor = revenue;
    const cashOutMinor = officeCutMinor + salaryMinor + subscriptionsMinor + otherCostsMinor;
    const netMinor = cashInMinor - cashOutMinor;
    if (cash !== null) cash = cash + netMinor;
    if (breakEvenMonth === null && netMinor >= 0 && month > 1) breakEvenMonth = month;
    if (cash !== null && cash < 0 && firstNegative === null) firstNegative = month;
    months.push({
      month,
      payingCustomers: paying,
      revenueMinor: revenue,
      officeCutMinor,
      retainedMinor,
      salaryMinor,
      subscriptionsMinor,
      otherCostsMinor,
      netMinor,
      cashInMinor,
      cashOutMinor,
      closingCashMinor: cash,
    });
  }

  const totals = months.reduce(
    (acc, row) => ({
      revenueMinor: acc.revenueMinor + row.revenueMinor,
      officeCutMinor: acc.officeCutMinor + row.officeCutMinor,
      netMinor: acc.netMinor + row.netMinor,
    }),
    { revenueMinor: 0, officeCutMinor: 0, netMinor: 0 },
  );

  let runwayMonths: number | null = null;
  if (assumptions.openingCashMinor !== null) {
    const lastPositive = months.filter((m) => (m.closingCashMinor ?? 0) >= 0).pop();
    runwayMonths = lastPositive ? lastPositive.month : 0;
  }

  return {
    currency: assumptions.currency,
    cashBasis: true,
    months,
    totals,
    warnings,
    breakEvenMonth,
    runwayMonths: firstNegative ? firstNegative - 1 : runwayMonths,
  };
}

/** Roushdy tester cohort: 10 free in month 1, then EGP 1,800/month. */
export function roushdyAssumptions(churnBps: number, openingCashMinor: number | null = 0): FinanceAssumptions {
  return parseAssumptions({
    currency: "EGP",
    months: 12,
    openingCashMinor,
    officeCutBps: 3000,
    salaryMinorPerMonth: 10_000 * 100,
    subscriptionCostsMinorPerMonth: 0,
    otherCostsMinorPerMonth: 0,
    churnBps,
    cohorts: [
      { id: "testers", startMonth: 1, customers: 10, trialMonths: 1, priceMinor: 1_800 * 100 },
    ],
  });
}

export function compareScenarios(
  base: FinanceAssumptions,
  overrides: Array<{ name: string; churnBps?: number; priceMinor?: number }>,
): Array<{ name: string; results: FinanceResults }> {
  if (overrides.length > STUDIO_LIMITS.maxScenarios) {
    throw new StudioError("too_many_scenarios", "At most 20 scenarios.");
  }
  return overrides.map((item) => {
    const next: FinanceAssumptions = {
      ...base,
      churnBps: item.churnBps ?? base.churnBps,
      cohorts: base.cohorts.map((c) => ({ ...c, priceMinor: item.priceMinor ?? c.priceMinor })),
    };
    return { name: item.name, results: runProjection(next) };
  });
}

export type InvoiceLine = { description: string; quantity: number; unitMinor: number };
export type InvoiceDraft = {
  customer: string;
  currency: string;
  lines: InvoiceLine[];
  discountBps: number;
  taxBps: number;
};

export function invoiceTotals(draft: InvoiceDraft): { subtotalMinor: number; discountMinor: number; taxMinor: number; totalMinor: number } {
  if (draft.lines.length > 50) throw new StudioError("too_many_lines", "An invoice may have at most 50 lines.");
  let subtotal = 0;
  for (const line of draft.lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 0 || !Number.isInteger(line.unitMinor) || line.unitMinor < 0) {
      throw new StudioError("invalid_invoice", "Line amounts must be non-negative integers.");
    }
    subtotal += line.quantity * line.unitMinor;
  }
  const discountMinor = applyBps(subtotal, draft.discountBps);
  const after = subtotal - discountMinor;
  const taxMinor = applyBps(after, draft.taxBps);
  return { subtotalMinor: subtotal, discountMinor, taxMinor, totalMinor: after + taxMinor };
}
