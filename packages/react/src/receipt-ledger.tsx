import { FinancialCustomFields } from "./custom-fields/editor.tsx";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post } from "./api.ts";
import { printDocument } from "./print-document.ts";

const amount = z.int().nonnegative();
const balance = z.object({
  currency: z.string(),
  totalMinor: amount,
  appliedMinor: amount,
  reversedMinor: amount,
  outstandingMinor: amount,
  creditMinor: amount,
  feeMinor: amount,
  taxMinor: amount,
  discountMinor: amount,
  netMinor: z.int(),
});
const receipt = z.object({
  id: z.uuid(),
  invoiceId: z.uuid(),
  contactId: z.uuid(),
  source: z.string(),
  externalId: z.string(),
  currency: z.string(),
  amountMinor: amount,
  feeMinor: amount,
  taxMinor: amount,
  discountMinor: amount,
  occurredAt: z.string(),
  status: z.enum(["pending", "failed", "settled"]),
  revision: z.int().positive(),
});
const reversal = z.object({
  id: z.uuid(),
  receiptId: z.uuid(),
  amountMinor: amount,
  externalId: z.string(),
});
const ledger = z.object({ balance, receipts: z.array(receipt), reversals: z.array(reversal) });
const statement = z.object({
  contactId: z.uuid(),
  items: z.array(
    z.object({
      invoiceId: z.uuid(),
      number: z.string(),
      issuedAt: z.string(),
      balance,
    }),
  ),
});
const today = () => new Date().toISOString().slice(0, 10);
const timestamp = (date: string) => new Date(date + "T00:00:00.000Z").toISOString();

export function ContactStatement({
  contactId,
  onDenied,
}: {
  contactId: string;
  onDenied: () => void;
}) {
  const [data, setData] = useState<z.infer<typeof statement>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError("");
    try {
      setData(await post("GetContactStatement", { contactId }, statement, onDenied));
    } catch {
      setError("Could not load the private statement.");
    } finally {
      setBusy(false);
    }
  }
  function print() {
    if (!data) {
      return;
    }
    try {
      printDocument(
        "Contact statement",
        data.items.map(
          (item) =>
            item.number +
            " · " +
            item.issuedAt.slice(0, 10) +
            " · " +
            item.balance.currency +
            " · Invoiced " +
            item.balance.totalMinor +
            " · Applied " +
            item.balance.appliedMinor +
            " · Outstanding " +
            item.balance.outstandingMinor +
            " · Credit " +
            item.balance.creditMinor +
            " minor units",
        ),
      );
    } catch {
      setError("The print window was blocked.");
    }
  }
  return (
    <section aria-label="Contact statement">
      <button type="button" disabled={busy} onClick={() => void load()}>
        View statement
      </button>
      {data && (
        <>
          <ul>
            {data.items.map((item) => (
              <li key={item.invoiceId}>
                {item.number} · {item.balance.currency} {item.balance.outstandingMinor} outstanding
                minor units
              </li>
            ))}
          </ul>
          <button type="button" onClick={print}>
            Print statement
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function InvoiceReceipts({
  invoiceId,
  currency,
  canWrite,
  onDenied,
}: {
  invoiceId: string;
  currency: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [data, setData] = useState<z.infer<typeof ledger>>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"receipt" | "reversal" | undefined>();
  const [receiptId, setReceiptId] = useState("");
  const [externalId, setExternalId] = useState("");
  const [source, setSource] = useState("manual");
  const [date, setDate] = useState(today);
  const [value, setValue] = useState(0);
  const [fee, setFee] = useState(0);
  const [tax, setTax] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [status, setStatus] = useState<"pending" | "failed" | "settled">("pending");
  useEffect(() => {
    let active = true;
    post("GetInvoiceLedger", { id: invoiceId }, ledger, onDenied)
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load the receipt ledger.");
        }
      });
    return () => {
      active = false;
    };
  }, [invoiceId, onDenied, revision]);
  function begin(next: "receipt" | "reversal", id = "") {
    setMode(next);
    setReceiptId(id);
    setExternalId("");
    setSource("manual");
    setDate(today());
    setValue(0);
    setFee(0);
    setTax(0);
    setDiscount(0);
    setStatus("pending");
    setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || busy || !mode) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "receipt") {
        await post(
          "RecordReceipt",
          {
            invoiceId,
            source,
            externalId,
            currency,
            amountMinor: value,
            feeMinor: fee,
            taxMinor: tax,
            discountMinor: discount,
            occurredAt: timestamp(date),
            status,
          },
          receipt,
          onDenied,
        );
      } else {
        await post(
          "RecordReversal",
          {
            receiptId,
            source,
            externalId,
            amountMinor: value,
            feeReturnedMinor: fee,
            taxReversedMinor: tax,
            discountReversedMinor: discount,
            occurredAt: timestamp(date),
          },
          reversal,
          onDenied,
        );
      }
      setMode(undefined);
      setRevision((n) => n + 1);
    } catch {
      setError("Could not confirm the entry. Retry with the same reference and values.");
    } finally {
      setBusy(false);
    }
  }
  async function change(item: z.infer<typeof receipt>, next: "settled" | "failed") {
    if (!canWrite || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post(
        "ChangeReceiptStatus",
        { id: item.id, revision: item.revision, status: next },
        receipt,
        onDenied,
      );
      setRevision((n) => n + 1);
    } catch {
      setError("Could not update the receipt. Reload before retrying.");
    } finally {
      setBusy(false);
    }
  }
  const number = (label: string, current: number, setter: (n: number) => void) => (
    <label>
      {label}
      <input
        type="number"
        min="0"
        step="1"
        required
        value={current}
        onChange={(e) => setter(Number(e.target.value))}
      />
    </label>
  );
  return (
    <section aria-label="Invoice receipts">
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <p>
            Outstanding {data.balance.currency} {data.balance.outstandingMinor} minor units · Credit{" "}
            {data.balance.creditMinor}
          </p>
          <ul>
            {data.receipts.map((item) => (
              <li key={item.id}>
                {item.externalId} · {item.status} · {item.amountMinor} minor units
                <FinancialCustomFields
                  ownerType="transaction"
                  ownerId={item.id}
                  canWrite={canWrite}
                  onDenied={onDenied}
                />
                {canWrite && item.status === "pending" && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void change(item, "settled")}
                    >
                      Mark settled
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void change(item, "failed")}
                    >
                      Mark failed
                    </button>
                  </>
                )}
                {canWrite && item.status === "settled" && (
                  <button type="button" onClick={() => begin("reversal", item.id)}>
                    Record reversal
                  </button>
                )}
              </li>
            ))}
          </ul>
          {data.reversals.length > 0 && (
            <ul>
              {data.reversals.map((item) => (
                <li key={item.id}>
                  Reversal {item.externalId} · {item.amountMinor} minor units
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {canWrite && !mode && (
        <button type="button" onClick={() => begin("receipt")}>
          Record receipt
        </button>
      )}
      {canWrite && mode && (
        <form onSubmit={(e) => void save(e)}>
          <fieldset disabled={busy}>
            <legend>{mode === "receipt" ? "Record receipt" : "Record reversal"}</legend>
            <label>
              Source
              <input required value={source} onChange={(e) => setSource(e.target.value)} />
            </label>
            <label>
              External reference
              <input required value={externalId} onChange={(e) => setExternalId(e.target.value)} />
            </label>
            <label>
              Recorded date
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            {number("Amount in minor units", value, setValue)}
            {number(
              mode === "receipt" ? "Fee in minor units" : "Returned fee in minor units",
              fee,
              setFee,
            )}
            {number(
              mode === "receipt" ? "Tax in minor units" : "Reversed tax in minor units",
              tax,
              setTax,
            )}
            {number(
              mode === "receipt" ? "Discount in minor units" : "Reversed discount in minor units",
              discount,
              setDiscount,
            )}
            {mode === "receipt" && (
              <label>
                Status
                <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                  <option value="pending">Pending</option>
                  <option value="settled">Settled</option>
                  <option value="failed">Failed</option>
                </select>
              </label>
            )}
            <button type="submit">Save {mode}</button>
            <button type="button" onClick={() => setMode(undefined)}>
              Cancel
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
