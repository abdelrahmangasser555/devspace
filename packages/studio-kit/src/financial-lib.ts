import { irr as irrLib, npv as npvLib, pmt as pmtLib } from "financial";

/** Thin wrappers around `financial` (MIT, numpy-financial port). */
export function npv(rate: number, cashFlows: number[]): number {
  return npvLib(rate, cashFlows);
}

export function irr(cashFlows: number[]): number {
  return irrLib(cashFlows);
}

export function pmt(rate: number, nper: number, presentValue: number, futureValue = 0): number {
  return pmtLib(rate, nper, presentValue, futureValue);
}

export const FINANCIAL_LIB = "financial@0.2.4" as const;
