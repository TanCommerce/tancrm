import { useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, results, RequestError } from "./api.ts";

const status = z.enum([
  "pending",
  "completed",
  "failed",
  "canceled",
  "partially-refunded",
  "refunded",
]);
const donation = z.object({
  id: z.uuid(),
  donationKey: z.string(),
  currency: z.string(),
  amountMinor: z.int(),
  refundedMinor: z.int(),
  status,
  revision: z.int(),
  occurredAt: z.string(),
});
const list = z.object({ items: z.array(donation), hasMore: z.boolean() });
const history = z.array(
  z.object({
    id: z.uuid(),
    eventKey: z.string(),
    status,
    refundedMinor: z.int(),
    occurredAt: z.string(),
  }),
);

export function Donations({
  canWrite,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<z.infer<typeof results>["items"]>([]);
  const [contactId, setContactId] = useState("");
  const [records, setRecords] = useState<z.infer<typeof list>>();
  const [events, setEvents] = useState<z.infer<typeof history>>();
  const [key, setKey] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [amount, setAmount] = useState("");
  const [refunded, setRefunded] = useState("0");
  const [state, setState] = useState<z.infer<typeof status>>("completed");
  const [pending, setPending] = useState<Record<string, unknown>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function search(e: FormEvent) {
    e.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setContactId("");
    setRecords(undefined);
    setEvents(undefined);
    try {
      setContacts((await post("SearchContacts", { query, limit: 25 }, results, onDenied)).items);
    } catch {
      setMessage("Could not search donors.");
    } finally {
      setBusy(false);
    }
  }
  async function load(offset = 0) {
    if (busy || !contactId) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const page = await post("ListDonations", { contactId, offset }, list, onDenied);
      setRecords((prior) =>
        offset && prior ? { ...page, items: [...prior.items, ...page.items] } : page,
      );
    } catch {
      setMessage("Could not load donations.");
    } finally {
      setBusy(false);
    }
  }
  async function record(e: FormEvent) {
    e.preventDefault();
    if (busy || !contactId) {
      return;
    }
    const payload = pending ?? {
      contactId,
      donationKey: key,
      eventKey: crypto.randomUUID(),
      currency,
      amountMinor: Number(amount),
      refundedMinor: Number(refunded),
      status: state,
      occurredAt: new Date().toISOString(),
    };
    setPending(payload);
    setBusy(true);
    setMessage("");
    try {
      await post("RecordDonation", payload, donation, onDenied);
      setPending(undefined);
      setKey("");
      setAmount("");
      setRefunded("0");
      setRecords(undefined);
      setEvents(undefined);
      setMessage("Donation event recorded.");
    } catch (error) {
      if (error instanceof RequestError && error.status >= 400 && error.status < 500) {
        setPending(undefined);
        setMessage("The event was rejected. Check the donor, amount and status.");
      } else {
        setMessage("Could not confirm the event. Retry the same event.");
      }
    } finally {
      setBusy(false);
    }
  }
  async function showHistory(id: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      setEvents(await post("ListDonationEvents", { donationId: id }, history, onDenied));
    } catch {
      setMessage("Could not load donation history.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Donations">
      <h2>Donations</h2>
      {message && <p role="status">{message}</p>}
      <form onSubmit={(e) => void search(e)}>
        <label>
          Find donor
          <input required value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="submit" disabled={busy || !!pending}>
          Search donors
        </button>
      </form>
      <label>
        Donor
        <select
          value={contactId}
          disabled={busy || !!pending}
          onChange={(e) => {
            setContactId(e.target.value);
            setRecords(undefined);
            setEvents(undefined);
          }}
        >
          <option value="">Choose donor</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.email}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={busy || !contactId} onClick={() => void load()}>
        List donations
      </button>
      {records && (
        <ul>
          {records.items.map((d) => (
            <li key={d.id}>
              {d.donationKey} · {d.currency} {d.amountMinor} minor units · {d.status} · refunded{" "}
              {d.refundedMinor}
              <button type="button" disabled={busy} onClick={() => void showHistory(d.id)}>
                Status history
              </button>
            </li>
          ))}
          {records.hasMore && (
            <li>
              <button type="button" disabled={busy} onClick={() => void load(records.items.length)}>
                More donations
              </button>
            </li>
          )}
        </ul>
      )}
      {events && (
        <section aria-label="Donation history">
          <ul>
            {events.map((e) => (
              <li key={e.id}>
                {e.occurredAt} · {e.status} · refunded {e.refundedMinor}
              </li>
            ))}
          </ul>
        </section>
      )}
      {canWrite && (
        <form onSubmit={(e) => void record(e)}>
          <fieldset disabled={busy || !!pending || !contactId}>
            <legend>Record donation event</legend>
            <label>
              Donation reference
              <input required value={key} onChange={(e) => setKey(e.target.value)} />
            </label>
            <label>
              Currency
              <input
                required
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              />
            </label>
            <label>
              Amount in minor units
              <input
                type="number"
                min="1"
                step="1"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              Refunded in minor units
              <input
                type="number"
                min="0"
                step="1"
                required
                value={refunded}
                onChange={(e) => setRefunded(e.target.value)}
              />
            </label>
            <label>
              Status
              <select
                value={state}
                onChange={(e) => setState(e.target.value as z.infer<typeof status>)}
              >
                {status.options.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit">Record donation event</button>
          </fieldset>
        </form>
      )}
      {pending && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void record({ preventDefault() {} } as FormEvent)}
        >
          Retry event
        </button>
      )}
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
    </section>
  );
}
