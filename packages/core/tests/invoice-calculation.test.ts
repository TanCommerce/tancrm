import { expect, it } from "vite-plus/test";
import { calculateInvoice } from "../src/invoice-calculation.ts";

it("reconciles fractional quantities, discounts, fees and shipping taxes", () => {
  const result = calculateInvoice({
    currency: "USD",
    lines: [
      {
        label: "Service",
        kind: "item",
        quantity: "1.5",
        unitMinor: 1000,
        discount: { type: "percent", bps: 1000 },
        taxBps: 1000,
      },
      { label: "Fee", kind: "fee", quantity: "1", unitMinor: 200, taxBps: 1000 },
    ],
    discount: { type: "fixed", minor: 150 },
    shipping: { minor: 300, taxBps: 1000 },
  });
  expect(result).toMatchObject({
    subtotalMinor: 1700,
    lineDiscountMinor: 150,
    invoiceDiscountMinor: 150,
    taxMinor: 140,
    shippingMinor: 300,
    shippingTaxMinor: 30,
    totalMinor: 1870,
  });
  expect(result.lines[0]).toMatchObject({
    netMinor: 1200,
    taxMinor: 120,
    allocatedDiscountMinor: 150,
  });
  expect(result.lines[1]).toMatchObject({ netMinor: 200, taxMinor: 20, allocatedDiscountMinor: 0 });
});

it("allocates rounding remainders deterministically and preserves totals", () => {
  const result = calculateInvoice({
    currency: "EUR",
    lines: ["A", "B", "C"].map((label) => ({
      label,
      kind: "item",
      quantity: "1",
      unitMinor: 1,
      taxBps: 0,
    })),
    discount: { type: "fixed", minor: 2 },
  });
  expect(result.lines.map((line) => line.allocatedDiscountMinor)).toEqual([1, 1, 0]);
  expect(result.totalMinor).toBe(1);
  expect(
    calculateInvoice({
      currency: "USD",
      lines: [{ label: "Half", kind: "item", quantity: "0.5", unitMinor: 1, taxBps: 0 }],
    }).totalMinor,
  ).toBe(1);
});

it("rejects invalid amounts, quantities, rates, excess discounts and unsafe totals", () => {
  const base = {
    currency: "USD",
    lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: 100, taxBps: 0 }],
  };
  for (const input of [
    { ...base, currency: "usd" },
    { ...base, lines: [{ ...base.lines[0], quantity: "-1" }] },
    { ...base, lines: [{ ...base.lines[0], quantity: "1.0001" }] },
    { ...base, lines: [{ ...base.lines[0], unitMinor: -1 }] },
    { ...base, lines: [{ ...base.lines[0], taxBps: 10_001 }] },
    { ...base, discount: { type: "fixed", minor: 101 } },
    {
      ...base,
      lines: [{ ...base.lines[0], unitMinor: Number.MAX_SAFE_INTEGER, quantity: "1000" }],
    },
  ]) {
    expect(() => calculateInvoice(input)).toThrow();
  }
});

it("handles zero eligible amounts and rejects invalid input without coercion", () => {
  const fee = { label: "Fee", kind: "fee", quantity: "1", unitMinor: 100, taxBps: 500 };
  expect(
    calculateInvoice({ currency: "USD", lines: [fee], discount: { type: "percent", bps: 10_000 } }),
  ).toMatchObject({ invoiceDiscountMinor: 0, taxMinor: 5, totalMinor: 105 });
  for (const quantity of ["", "abc", "0", "00", "1e2", "1000001", "1.2345"]) {
    expect(() => calculateInvoice({ currency: "USD", lines: [{ ...fee, quantity }] })).toThrow();
  }
  expect(() => calculateInvoice({ currency: "ZZZ", lines: [fee] })).toThrow();
  expect(() =>
    calculateInvoice({
      currency: "USD",
      lines: [{ ...fee, discount: { type: "fixed", minor: 101 } }],
    }),
  ).toThrow();
});

it("rounds percentage discounts and taxes on the discounted amount", () => {
  const result = calculateInvoice({
    currency: "GBP",
    lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: 101, taxBps: 2000 }],
    discount: { type: "percent", bps: 5000 },
  });
  expect(result).toMatchObject({ invoiceDiscountMinor: 51, taxMinor: 10, totalMinor: 60 });
  expect(result.lines[0]).toMatchObject({ netMinor: 50, taxMinor: 10 });
});
