import { BRAIN_EVENT_KINDS, BRAIN_MONEY_CATEGORIES, BRAIN_MONEY_DIRECTIONS } from "./limits.js";
import { BrainError, type BrainEventKind, type BrainMoneyCategory, type BrainMoneyDirection } from "./types.js";

export function assertEventKind(value: string): BrainEventKind {
  if (!(BRAIN_EVENT_KINDS as readonly string[]).includes(value)) {
    throw new BrainError("invalid_kind", `Unknown event kind "${value}".`);
  }
  return value as BrainEventKind;
}

export function assertMoneyDirection(value: string): BrainMoneyDirection {
  if (!(BRAIN_MONEY_DIRECTIONS as readonly string[]).includes(value)) {
    throw new BrainError("invalid_direction", "Money direction must be in or out.");
  }
  return value as BrainMoneyDirection;
}

export function assertMoneyCategory(value: string): BrainMoneyCategory | string {
  const cleaned = value.trim().toLowerCase();
  if (!cleaned) throw new BrainError("invalid_category", "A money category is required.");
  if ((BRAIN_MONEY_CATEGORIES as readonly string[]).includes(cleaned)) return cleaned as BrainMoneyCategory;
  return cleaned.slice(0, 32);
}

export function assertAmountMinor(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 100_000_000_000) {
    throw new BrainError("invalid_amount", "Amount must be a non-negative integer of minor units.");
  }
  return value;
}

export function assertCurrency(value: string): string {
  const cleaned = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(cleaned)) {
    throw new BrainError("invalid_currency", "Currency must be a 3-letter code.");
  }
  return cleaned;
}
