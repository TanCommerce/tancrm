import { z } from "zod";

const discount = z.discriminatedUnion("type", [
  z.object({ type: z.literal("fixed"), minor: z.int().nonnegative() }),
  z.object({ type: z.literal("percent"), bps: z.int().min(0).max(10_000) }),
]);
export const pricing = z.object({
  currency: z.string(),
  lines: z.array(
    z.object({
      label: z.string(),
      kind: z.enum(["item", "fee"]),
      quantity: z.string(),
      unitMinor: z.int().nonnegative(),
      taxBps: z.int().min(0).max(10_000),
      discount: discount.optional(),
    }),
  ),
  discount: discount.optional(),
  shipping: z
    .object({ minor: z.int().nonnegative(), taxBps: z.int().min(0).max(10_000) })
    .optional(),
});
export const total = z.object({
  currency: z.string(),
  subtotalMinor: z.int().nonnegative(),
  lineDiscountMinor: z.int().nonnegative(),
  invoiceDiscountMinor: z.int().nonnegative(),
  taxMinor: z.int().nonnegative(),
  shippingMinor: z.int().nonnegative(),
  shippingTaxMinor: z.int().nonnegative(),
  totalMinor: z.int().nonnegative(),
});
export type Pricing = z.infer<typeof pricing>;
export const initialPricing = (): Pricing => ({
  currency: "USD",
  lines: [{ label: "", kind: "item", quantity: "1", unitMinor: 0, taxBps: 0 }],
});

type Discount = z.infer<typeof discount>;
function DiscountControl({
  value,
  onChange,
  label,
}: {
  value?: Discount;
  onChange: (value?: Discount) => void;
  label: string;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <label>
        Discount type
        <select
          value={value?.type ?? "none"}
          onChange={(event) => {
            const type = event.target.value;
            onChange(
              type === "fixed"
                ? { type, minor: 0 }
                : type === "percent"
                  ? { type, bps: 0 }
                  : undefined,
            );
          }}
        >
          <option value="none">None</option>
          <option value="fixed">Fixed</option>
          <option value="percent">Percentage</option>
        </select>
      </label>
      {value && (
        <label>
          {value.type === "fixed" ? "Discount in minor units" : "Discount basis points"}
          <input
            type="number"
            min="0"
            max={value.type === "percent" ? 10_000 : undefined}
            step="1"
            value={value.type === "fixed" ? value.minor : value.bps}
            onChange={(event) =>
              onChange(
                value.type === "fixed"
                  ? { type: "fixed", minor: Number(event.target.value) }
                  : { type: "percent", bps: Number(event.target.value) },
              )
            }
          />
        </label>
      )}
    </fieldset>
  );
}

export function PricingEditor({
  prices,
  onChange,
  discountLabel,
}: {
  prices: Pricing;
  onChange: (next: Pricing) => void;
  discountLabel: string;
}) {
  function line(index: number, patch: Partial<Pricing["lines"][number]>) {
    onChange({
      ...prices,
      lines: prices.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)),
    });
  }
  const changePrices = onChange;
  return (
    <>
      <label>
        Currency
        <input
          value={prices.currency}
          maxLength={3}
          onChange={(e) => changePrices({ ...prices, currency: e.target.value.toUpperCase() })}
        />
      </label>
      {prices.lines.map((l, i) => (
        <fieldset key={i}>
          <legend>Line {i + 1}</legend>
          <label>
            Label
            <input value={l.label} required onChange={(e) => line(i, { label: e.target.value })} />
          </label>
          <label>
            Kind
            <select
              value={l.kind}
              onChange={(e) => line(i, { kind: e.target.value as "item" | "fee" })}
            >
              <option value="item">Item</option>
              <option value="fee">Fee</option>
            </select>
          </label>
          <label>
            Quantity
            <input value={l.quantity} onChange={(e) => line(i, { quantity: e.target.value })} />
          </label>
          <label>
            Unit price in minor units
            <input
              type="number"
              min="0"
              step="1"
              value={l.unitMinor}
              onChange={(e) => line(i, { unitMinor: Number(e.target.value) })}
            />
          </label>
          <label>
            Tax basis points
            <input
              type="number"
              min="0"
              max="10000"
              step="1"
              value={l.taxBps}
              onChange={(e) => line(i, { taxBps: Number(e.target.value) })}
            />
          </label>
          <DiscountControl
            label="Line discount"
            value={l.discount}
            onChange={(value) => line(i, { discount: value })}
          />
          {prices.lines.length > 1 && (
            <button
              type="button"
              onClick={() =>
                changePrices({ ...prices, lines: prices.lines.filter((_, n) => n !== i) })
              }
            >
              Remove line
            </button>
          )}
        </fieldset>
      ))}
      <button
        type="button"
        disabled={prices.lines.length >= 200}
        onClick={() =>
          changePrices({
            ...prices,
            lines: [
              ...prices.lines,
              { label: "", kind: "item", quantity: "1", unitMinor: 0, taxBps: 0 },
            ],
          })
        }
      >
        Add line
      </button>
      <DiscountControl
        label={discountLabel}
        value={prices.discount}
        onChange={(value) => changePrices({ ...prices, discount: value })}
      />
      <label>
        Include shipping
        <input
          type="checkbox"
          checked={Boolean(prices.shipping)}
          onChange={(e) =>
            changePrices({
              ...prices,
              shipping: e.target.checked ? { minor: 0, taxBps: 0 } : undefined,
            })
          }
        />
      </label>
      {prices.shipping && (
        <>
          <label>
            Shipping in minor units
            <input
              type="number"
              min="0"
              step="1"
              value={prices.shipping.minor}
              onChange={(e) =>
                changePrices({
                  ...prices,
                  shipping: { ...prices.shipping!, minor: Number(e.target.value) },
                })
              }
            />
          </label>
          <label>
            Shipping tax basis points
            <input
              type="number"
              min="0"
              max="10000"
              step="1"
              value={prices.shipping.taxBps}
              onChange={(e) =>
                changePrices({
                  ...prices,
                  shipping: { ...prices.shipping!, taxBps: Number(e.target.value) },
                })
              }
            />
          </label>
        </>
      )}
    </>
  );
}
