import { useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post } from "./api.ts";

const growth = z.object({
  start: z.string(),
  end: z.string(),
  total: z.int().nonnegative(),
  undated: z.int().nonnegative(),
  buckets: z.array(z.object({ date: z.string(), count: z.int().nonnegative() })),
});
const value = z.object({
  contactId: z.uuid(),
  contactName: z.string(),
  currency: z.string(),
  appliedMinor: z.int().nonnegative(),
  reversedMinor: z.int().nonnegative(),
  feeMinor: z.int().nonnegative(),
  taxMinor: z.int().nonnegative(),
  discountMinor: z.int().nonnegative(),
  netMinor: z.int(),
});
const values = z.object({ items: z.array(value), hasMore: z.boolean() });
const date = (time: number) => new Date(time).toISOString().slice(0, 10);

export function CRMReports({ onClose, onDenied }: { onClose: () => void; onDenied: () => void }) {
  const [start, setStart] = useState(() => date(Date.now() - 30 * 86_400_000));
  const [end, setEnd] = useState(() => date(Date.now() + 86_400_000));
  const [report, setReport] = useState<z.infer<typeof growth>>();
  const [items, setItems] = useState<Array<z.infer<typeof value>>>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function loadGrowth(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    setReport(undefined);
    try {
      setReport(await post("GetGrowthReport", { start, end }, growth, onDenied));
    } catch {
      setError("Could not load growth. Check the UTC date range.");
    } finally {
      setBusy(false);
    }
  }
  async function loadValues(offset = 0) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const page = await post("GetContactValueReport", { offset }, values, onDenied);
      setItems((prior) => (offset ? [...prior, ...page.items] : page.items));
      setMore(page.hasMore);
    } catch {
      setError("Could not load contact values.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="CRM reports">
      <h2>CRM reports</h2>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={(e) => void loadGrowth(e)}>
        <fieldset disabled={busy}>
          <legend>Contact growth</legend>
          <label>
            Start date UTC
            <input type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            End date UTC, exclusive
            <input type="date" required value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
          <button type="submit">Run growth report</button>
        </fieldset>
      </form>
      {report && (
        <section aria-label="Growth results">
          <p>
            {report.total} active contacts · {report.undated} undated
          </p>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Contacts</th>
              </tr>
            </thead>
            <tbody>
              {report.buckets.map((b) => (
                <tr key={b.date}>
                  <td>{b.date}</td>
                  <td>{b.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <button type="button" disabled={busy} onClick={() => void loadValues()}>
        Run contact value report
      </button>
      {items.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Contact</th>
              <th>Currency</th>
              <th>Applied</th>
              <th>Reversed</th>
              <th>Fees</th>
              <th>Tax</th>
              <th>Discount</th>
              <th>Net</th>
            </tr>
          </thead>
          <tbody>
            {items.map((v) => (
              <tr key={v.contactId + v.currency}>
                <td>{v.contactName}</td>
                <td>{v.currency}</td>
                <td>{v.appliedMinor}</td>
                <td>{v.reversedMinor}</td>
                <td>{v.feeMinor}</td>
                <td>{v.taxMinor}</td>
                <td>{v.discountMinor}</td>
                <td>{v.netMinor}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {more && (
        <button type="button" disabled={busy} onClick={() => void loadValues(items.length)}>
          More values
        </button>
      )}
      <button type="button" onClick={onClose}>
        Close reports
      </button>
    </section>
  );
}
