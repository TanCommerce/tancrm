import { FinancialCustomFields } from "./custom-fields/editor.tsx";
import { printDocument } from "./print-document.ts";
import { ContactStatement, InvoiceReceipts } from "./receipt-ledger.tsx";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post } from "./api.ts";
import { initialPricing, pricing, PricingEditor, total } from "./pricing-editor.tsx";
import type { Pricing } from "./pricing-editor.tsx";

const invoice = z.object({
  id: z.uuid(),
  contactId: z.uuid(),
  number: z.string(),
  state: z.enum(["issued", "deleted"]),
  pricing,
  total,
  issuedAt: z.iso.datetime(),
  revision: z.int().positive(),
});
const page = z.object({ items: z.array(invoice), hasMore: z.boolean() });
type Invoice = z.infer<typeof invoice>;

export function ContactInvoices({
  contactId,
  canWrite,
  ledgerAvailable,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  ledgerAvailable: boolean;
  onDenied: () => void;
}) {
  const [openLedger, setOpenLedger] = useState<string>();
  const [items, setItems] = useState<Array<Invoice>>([]);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState(false);
  const [prices, setPrices] = useState<Pricing>(initialPricing);
  const [preview, setPreview] = useState<z.infer<typeof total>>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const key = useRef(crypto.randomUUID());

  useEffect(() => {
    let active = true;
    setItems([]);
    post("ListInvoices", { contactId }, page, onDenied)
      .then((result) => {
        if (active) {
          setItems(result.items);
          setMore(result.hasMore);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load invoices.");
        }
      });
    return () => {
      active = false;
    };
  }, [contactId, onDenied]);

  function begin() {
    key.current = crypto.randomUUID();
    setPrices(initialPricing());
    setPreview(undefined);
    setUncertain(false);
    setError("");
    setEditing(true);
  }
  async function showPreview() {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      setPreview(await post("PreviewProposalPricing", prices, total, onDenied));
    } catch {
      setPreview(undefined);
      setError("Check the quantities, amounts, currency and rates.");
    } finally {
      setBusy(false);
    }
  }
  async function issue(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await post(
        "IssueInvoice",
        { key: key.current, contactId, pricing: prices },
        invoice,
        onDenied,
      );
      setItems((prior) => [saved, ...prior.filter((item) => item.id !== saved.id)]);
      setEditing(false);
      setUncertain(false);
    } catch {
      setUncertain(true);
      setError("Issuance could not be confirmed. Retry the same invoice to recover its number.");
    } finally {
      setBusy(false);
    }
  }
  async function nextPage() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await post(
        "ListInvoices",
        { contactId, offset: items.length },
        page,
        onDenied,
      );
      setItems((prior) => [
        ...prior,
        ...result.items.filter((item) => !prior.some((p) => p.id === item.id)),
      ]);
      setMore(result.hasMore);
    } catch {
      setError("Could not load more invoices.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Contact invoices">
      <h3>Invoices</h3>
      {error && <p role="alert">{error}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.number} · {item.state} · {item.total.currency} {item.total.totalMinor} minor units
            <button
              type="button"
              onClick={() => {
                try {
                  printDocument("Invoice " + item.number, [
                    "Issued " + item.issuedAt.slice(0, 10),
                    ...item.pricing.lines.map(
                      (line) =>
                        line.label +
                        " · " +
                        line.quantity +
                        " × " +
                        line.unitMinor +
                        " minor units",
                    ),
                    "Subtotal " + item.total.subtotalMinor,
                    "Discounts " + (item.total.lineDiscountMinor + item.total.invoiceDiscountMinor),
                    "Tax " + (item.total.taxMinor + item.total.shippingTaxMinor),
                    "Shipping " + item.total.shippingMinor,
                    "Total " + item.total.currency + " " + item.total.totalMinor + " minor units",
                  ]);
                } catch {
                  setError("The print window was blocked.");
                }
              }}
            >
              Print invoice
            </button>
            {ledgerAvailable && (
              <button
                type="button"
                onClick={() => setOpenLedger(openLedger === item.id ? undefined : item.id)}
              >
                Receipts
              </button>
            )}
            {ledgerAvailable && openLedger === item.id && (
              <InvoiceReceipts
                invoiceId={item.id}
                currency={item.total.currency}
                canWrite={canWrite}
                onDenied={onDenied}
              />
            )}
            <FinancialCustomFields
              ownerType="invoice"
              ownerId={item.id}
              canWrite={canWrite}
              onDenied={onDenied}
            />
            <details>
              <summary>View invoice</summary>
              <ul>
                {item.pricing.lines.map((line, i) => (
                  <li key={i}>
                    {line.label} · {line.quantity} × {line.unitMinor} minor units
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      {ledgerAvailable && <ContactStatement contactId={contactId} onDenied={onDenied} />}
      {more && (
        <button type="button" disabled={busy} onClick={() => void nextPage()}>
          More invoices
        </button>
      )}
      {!editing && canWrite && (
        <button type="button" onClick={begin}>
          New invoice
        </button>
      )}
      {editing && (
        <form onSubmit={(event) => void issue(event)}>
          <fieldset disabled={busy}>
            <legend>New invoice</legend>
            <fieldset disabled={uncertain}>
              <legend>Invoice pricing</legend>
              <PricingEditor
                prices={prices}
                onChange={(next) => {
                  setPrices(next);
                  setPreview(undefined);
                }}
                discountLabel="Invoice discount"
              />
              <button type="button" onClick={() => void showPreview()}>
                Preview invoice total
              </button>
            </fieldset>
            {preview && (
              <p role="status">
                Total {preview.currency} {preview.totalMinor} minor units
              </p>
            )}
            <button type="submit">{uncertain ? "Retry invoice" : "Issue invoice"}</button>
            {!uncertain && (
              <button type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </fieldset>
        </form>
      )}
    </section>
  );
}
