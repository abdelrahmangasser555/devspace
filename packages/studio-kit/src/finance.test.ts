import assert from "node:assert/strict";
import test from "node:test";
import { invoiceTotals, roushdyAssumptions, runProjection } from "./finance-model.js";
import { cellKey, evaluateSheet, neutraliseFormulaInjection } from "./formula.js";
import { parseXlsx, recalcWorkbook, resultsToWorkbook } from "./xlsx.js";

test("C3 zero-churn testers: EGP 18,000 / 5,400 / 12,600 from month 2", () => {
  const results = runProjection(roushdyAssumptions(0, 0));
  const month1 = results.months[0];
  assert.equal(month1.payingCustomers, 0);
  assert.equal(month1.revenueMinor, 0);
  assert.equal(month1.salaryMinor, 1_000_000);
  assert.equal(month1.netMinor, -1_000_000);

  const month2 = results.months[1];
  assert.equal(month2.payingCustomers, 10);
  assert.equal(month2.revenueMinor, 1_800_000);
  assert.equal(month2.officeCutMinor, 540_000);
  assert.equal(month2.retainedMinor, 1_260_000);
  assert.equal(month2.netMinor, 260_000);

  for (const row of results.months.slice(1)) {
    assert.equal(row.payingCustomers, 10);
    assert.equal(row.revenueMinor, 1_800_000);
    assert.equal(row.officeCutMinor, 540_000);
  }
});

test("C3 churn 5/10/15 percent pins 12 months", () => {
  const five = runProjection(roushdyAssumptions(500, 0)).months.map((m) => m.payingCustomers);
  const ten = runProjection(roushdyAssumptions(1000, 0)).months.map((m) => m.payingCustomers);
  const fifteen = runProjection(roushdyAssumptions(1500, 0)).months.map((m) => m.payingCustomers);
  assert.deepEqual(five, [0, 10, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]);
  assert.deepEqual(ten, [0, 10, 9, 8, 7, 6, 5, 4, 4, 4, 4, 4]);
  assert.deepEqual(fifteen, [0, 10, 8, 7, 6, 5, 4, 3, 3, 3, 3, 3]);
});

test("missing opening cash is flagged and closing cash stays null", () => {
  const results = runProjection(roushdyAssumptions(0, null));
  assert.ok(results.warnings.includes("opening_cash_required"));
  assert.equal(results.months[0].closingCashMinor, null);
});

test("closing cash equals opening + inflows − outflows", () => {
  const results = runProjection(roushdyAssumptions(0, 5_000_000));
  let cash = 5_000_000;
  for (const row of results.months) {
    cash = cash + row.cashInMinor - row.cashOutMinor;
    assert.equal(row.closingCashMinor, cash);
    assert.equal(row.netMinor, row.cashInMinor - row.cashOutMinor);
  }
});

test("invoice totals, discounts and tax", () => {
  const totals = invoiceTotals({
    customer: "Acme",
    currency: "EGP",
    lines: [{ description: "Seat", quantity: 2, unitMinor: 180_000 }],
    discountBps: 1000,
    taxBps: 0,
  });
  assert.equal(totals.subtotalMinor, 360_000);
  assert.equal(totals.discountMinor, 36_000);
  assert.equal(totals.totalMinor, 324_000);
});

test("formula engine SUM/IF and circular detection", async () => {
  const sheet = new Map([
    [cellKey(0, 0), { value: 10 }],
    [cellKey(0, 1), { value: 20 }],
    [cellKey(0, 2), { formula: "=SUM(A1:A2)" }],
    [cellKey(1, 0), { formula: "=IF(A3>0, A3, 0)" }],
  ]);
  const values = await evaluateSheet(sheet);
  assert.equal(values.get("A3"), 30);
  assert.equal(values.get("B1"), 30);
  const loop = new Map([
    ["A1", { formula: "=A2" }],
    ["A2", { formula: "=A1" }],
  ]);
  await assert.rejects(() => evaluateSheet(loop));
});

test("XLSX round-trip recalculates office cut to the minor unit", async () => {
  const assumptions = roushdyAssumptions(0, 0);
  const results = runProjection(assumptions);
  const started = Date.now();
  const bytes = await resultsToWorkbook({ title: "Roushdy", assumptionsJson: JSON.stringify(assumptions), results });
  const sheets = await parseXlsx(bytes);
  const monthly = sheets.find((s) => s.name === "Monthly");
  assert.ok(monthly);
  // Cached results must be present when the exported workbook is first opened.
  assert.equal(monthly.rows[1][3], 0);
  assert.equal(monthly.rows[1][4], 0);
  assert.equal(Number(monthly.rows[2][2]), 18000);
  assert.equal(Number(monthly.rows[2][3]), 5400);
  assert.equal(Number(monthly.rows[2][4]), 12600);
  assert.equal(Number(monthly.rows[2][6]), 12600 - Number(monthly.rows[2][5]));
  const recalculated = (await recalcWorkbook(sheets)).find((s) => s.name === "Monthly");
  assert.ok(recalculated);
  const month2Revenue = Number(recalculated.rows[2][2]);
  const month2Cut = Number(recalculated.rows[2][3]);
  assert.equal(month2Revenue, 18000);
  assert.equal(Math.round(month2Cut * 100), 540_000);
  console.log(`finance xlsx round-trip wallMs=${Date.now() - started}`);
});

test("CSV formula injection is neutralised", () => {
  assert.equal(neutraliseFormulaInjection("=1+1"), "'=1+1");
  assert.equal(neutraliseFormulaInjection("hello"), "hello");
});
