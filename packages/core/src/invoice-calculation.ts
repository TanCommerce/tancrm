import { z } from "zod";

const minor = z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const rate = z.int().min(0).max(10_000);
const discount = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("fixed"), minor }),
  z.strictObject({ type: z.literal("percent"), bps: rate }),
]);
const quantityPattern = /^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/;
const currencies = new Set(Intl.supportedValuesOf("currency"));
export const invoiceCalculationInput = z.strictObject({
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .refine((code) => currencies.has(code), "Unsupported currency."),
  lines: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(200),
        kind: z.enum(["item", "fee"]),
        quantity: z
          .string()
          .max(11)
          .regex(quantityPattern)
          .refine(
            (value) =>
              quantityPattern.test(value) &&
              quantityThousandths(value) > 0n &&
              quantityThousandths(value) <= 1_000_000_000n,
          ),
        unitMinor: minor,
        discount: discount.optional(),
        taxBps: rate,
      }),
    )
    .min(1)
    .max(200),
  discount: discount.optional(),
  shipping: z.strictObject({ minor, taxBps: rate }).optional(),
});

function quantityThousandths(value: string) {
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0"));
}
function rounded(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}
function safe(value: bigint) {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Invoice amount exceeds the supported range.");
  }
  return Number(value);
}
function discountAmount(base: bigint, choice: z.output<typeof discount> | undefined) {
  const amount = !choice
    ? 0n
    : choice.type === "fixed"
      ? BigInt(choice.minor)
      : rounded(base * BigInt(choice.bps), 10_000n);
  if (amount > base) {
    throw new RangeError("Discount exceeds the eligible amount.");
  }
  return amount;
}

/** Tax-exclusive prices. Each line and its tax round half up in minor units. */
export function calculateInvoice(input: unknown) {
  const data = invoiceCalculationInput.parse(input);
  const lines = data.lines.map((line) => {
    const gross = rounded(quantityThousandths(line.quantity) * BigInt(line.unitMinor), 1000n);
    const reduction = discountAmount(gross, line.discount);
    return { ...line, gross, reduction, eligible: line.kind === "item" ? gross - reduction : 0n };
  });
  const eligible = lines.reduce((sum, line) => sum + line.eligible, 0n);
  const invoiceDiscount = discountAmount(eligible, data.discount);
  const allocations = lines.map((line, index) => ({
    index,
    amount: eligible ? (invoiceDiscount * line.eligible) / eligible : 0n,
    remainder: eligible ? (invoiceDiscount * line.eligible) % eligible : 0n,
  }));
  let remaining = invoiceDiscount - allocations.reduce((sum, line) => sum + line.amount, 0n);
  for (const allocation of [...allocations].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  )) {
    if (!remaining) {
      break;
    }
    allocation.amount += 1n;
    remaining -= 1n;
  }
  const calculated = lines.map((line, index) => {
    const allocated = allocations[index].amount;
    const net = line.gross - line.reduction - allocated;
    const tax = rounded(net * BigInt(line.taxBps), 10_000n);
    return {
      label: line.label,
      kind: line.kind,
      quantity: line.quantity,
      unitMinor: line.unitMinor,
      ...(line.discount ? { discount: line.discount } : null),
      taxBps: line.taxBps,
      grossMinor: safe(line.gross),
      lineDiscountMinor: safe(line.reduction),
      allocatedDiscountMinor: safe(allocated),
      netMinor: safe(net),
      taxMinor: safe(tax),
    };
  });
  const sum = (key: "grossMinor" | "lineDiscountMinor" | "taxMinor") =>
    calculated.reduce((total, line) => total + BigInt(line[key]), 0n);
  const shipping = BigInt(data.shipping?.minor ?? 0);
  const shippingTax = rounded(shipping * BigInt(data.shipping?.taxBps ?? 0), 10_000n);
  const subtotal = sum("grossMinor");
  const lineDiscount = sum("lineDiscountMinor");
  const tax = sum("taxMinor");
  return {
    currency: data.currency,
    lines: calculated,
    ...(data.discount ? { discount: data.discount } : null),
    ...(data.shipping ? { shipping: data.shipping } : null),
    subtotalMinor: safe(subtotal),
    lineDiscountMinor: safe(lineDiscount),
    invoiceDiscountMinor: safe(invoiceDiscount),
    taxMinor: safe(tax),
    shippingMinor: safe(shipping),
    shippingTaxMinor: safe(shippingTax),
    totalMinor: safe(subtotal - lineDiscount - invoiceDiscount + tax + shipping + shippingTax),
  };
}
