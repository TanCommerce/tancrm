import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";

const profile = z.object({
  id: z.uuid(),
  revision: z.int().positive(),
  name: z.string(),
  email: z.string(),
  address1: z.string().optional(),
  address2: z.string().optional(),
  city: z.string().optional(),
  county: z.string().optional(),
  postcode: z.string().optional(),
  country: z.string().optional(),
});
const proposal = z.object({
  id: z.uuid(),
  revision: z.int().positive(),
  number: z.string(),
  state: z.enum(["issued", "accepted"]),
  title: z.string(),
  content: z.string(),
  total: z.object({ currency: z.string(), totalMinor: z.int().nonnegative() }),
});
const invoice = z.object({
  id: z.uuid(),
  number: z.string(),
  issuedAt: z.string(),
  total: z.object({ currency: z.string(), totalMinor: z.int().nonnegative() }),
});
const transactions = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      amountMinor: z.int().positive(),
      currency: z.string(),
      occurredAt: z.string(),
      status: z.string(),
    }),
  ),
  reversals: z.array(
    z.object({ id: z.uuid(), amountMinor: z.int().positive(), occurredAt: z.string() }),
  ),
});
async function request<T>(endpoint: string, data: unknown, schema: z.ZodType<T>): Promise<T> {
  const url = new URL(endpoint, window.location.origin);
  if (url.origin !== window.location.origin) {
    throw new Error("Portal endpoint must be same origin.");
  }
  const response = await fetch(url, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    throw new Error(String(response.status));
  }
  return schema.parse(await response.json());
}
const editable = ["name", "address1", "address2", "city", "county", "postcode", "country"] as const;
const labels: Record<(typeof editable)[number], string> = {
  name: "Name",
  address1: "Address line 1",
  address2: "Address line 2",
  city: "City",
  county: "State or county",
  postcode: "Postal code",
  country: "Country",
};

/** Host the endpoint behind an authenticated, expiring client session. */
export function ClientPortal({ endpoint }: { endpoint: string }) {
  const [person, setPerson] = useState<z.infer<typeof profile>>();
  const [draft, setDraft] = useState<Record<string, string>>();
  const [quotes, setQuotes] = useState<Array<z.infer<typeof proposal>>>([]);
  const [invoices, setInvoices] = useState<Array<z.infer<typeof invoice>>>([]);
  const [history, setHistory] = useState<z.infer<typeof transactions>>();
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState<"profile" | "proposals" | "invoices">("profile");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  function fail(cause: unknown) {
    if (cause instanceof Error && cause.message === "403") {
      setPerson(undefined);
      setDraft(undefined);
      setQuotes([]);
      setInvoices([]);
      setHistory(undefined);
      setDenied(true);
    } else {
      setError("The request could not be completed. Reload and try again.");
    }
  }
  useEffect(() => {
    let active = true;
    request(endpoint, { action: "profile" }, profile)
      .then((p) => {
        if (active) {
          setPerson(p);
        }
      })
      .catch((error_: unknown) => {
        if (active) {
          fail(error_);
        }
      });
    return () => {
      active = false;
    };
  }, [endpoint]);
  async function open(next: typeof tab, offset = 0) {
    setBusy(true);
    setError("");
    setHistory(undefined);
    try {
      if (next === "proposals") {
        const page = await request(
          endpoint,
          { action: next, offset },
          z.object({ items: z.array(proposal), hasMore: z.boolean() }),
        );
        setQuotes((prior) => (offset ? [...prior, ...page.items] : page.items));
        setMore(page.hasMore);
      } else if (next === "invoices") {
        const page = await request(
          endpoint,
          { action: next, offset },
          z.object({ items: z.array(invoice), hasMore: z.boolean() }),
        );
        setInvoices((prior) => (offset ? [...prior, ...page.items] : page.items));
        setMore(page.hasMore);
      }
      setTab(next);
      setDraft(undefined);
    } catch (error_) {
      fail(error_);
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!person || !draft || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await request(
        endpoint,
        { action: "update-profile", revision: person.revision, fields: draft },
        profile,
      );
      setPerson(updated);
      setDraft(undefined);
    } catch (error_) {
      fail(error_);
    } finally {
      setBusy(false);
    }
  }
  async function accept(item: z.infer<typeof proposal>) {
    setBusy(true);
    setError("");
    try {
      const updated = await request(
        endpoint,
        { action: "accept-proposal", id: item.id, revision: item.revision },
        proposal,
      );
      setQuotes((prior) => prior.map((q) => (q.id === updated.id ? updated : q)));
    } catch (error_) {
      fail(error_);
    } finally {
      setBusy(false);
    }
  }
  async function showHistory(id: string) {
    setBusy(true);
    setError("");
    try {
      setHistory(await request(endpoint, { action: "transactions", id }, transactions));
    } catch (error_) {
      fail(error_);
    } finally {
      setBusy(false);
    }
  }
  if (denied) {
    return <p role="alert">Portal access is unavailable.</p>;
  }
  if (!person) {
    return <p role={error ? "alert" : "status"}>{error || "Loading portal…"}</p>;
  }
  return (
    <section aria-label="Client portal">
      <h1>Client portal</h1>
      <nav aria-label="Portal sections">
        {(["profile", "proposals", "invoices"] as const).map((item) => (
          <button
            key={item}
            type="button"
            disabled={busy}
            aria-current={tab === item ? "page" : undefined}
            onClick={() => void open(item)}
          >
            {item}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {tab === "profile" &&
        (draft ? (
          <form onSubmit={(e) => void save(e)}>
            <fieldset disabled={busy}>
              <legend>Edit profile</legend>
              {editable.map((key) => (
                <label key={key}>
                  {labels[key]}
                  <input
                    required={key === "name"}
                    value={draft[key] ?? ""}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                  />
                </label>
              ))}
              <button type="submit">Save profile</button>
              <button type="button" onClick={() => setDraft(undefined)}>
                Cancel
              </button>
            </fieldset>
          </form>
        ) : (
          <>
            <h2>Profile</h2>
            <p>{person.name}</p>
            <p>{person.email}</p>
            {editable.slice(1).map((key) => (person[key] ? <p key={key}>{person[key]}</p> : null))}
            <button
              type="button"
              onClick={() =>
                setDraft(Object.fromEntries(editable.map((key) => [key, person[key] ?? ""])))
              }
            >
              Edit profile
            </button>
          </>
        ))}
      {tab === "proposals" && (
        <>
          <h2>Proposals</h2>
          <ul>
            {quotes.map((item) => (
              <li key={item.id}>
                <h3>
                  {item.number} · {item.title}
                </h3>
                <p>{item.content}</p>
                <p>
                  {item.total.currency} {item.total.totalMinor} minor units · {item.state}
                </p>
                {item.state === "issued" && (
                  <button type="button" disabled={busy} onClick={() => void accept(item)}>
                    Accept proposal
                  </button>
                )}
              </li>
            ))}
          </ul>
          {more && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void open("proposals", quotes.length)}
            >
              More proposals
            </button>
          )}
        </>
      )}
      {tab === "invoices" && (
        <>
          <h2>Invoices</h2>
          <ul>
            {invoices.map((item) => (
              <li key={item.id}>
                {item.number} · {item.total.currency} {item.total.totalMinor} minor units
                <button type="button" disabled={busy} onClick={() => void showHistory(item.id)}>
                  View transactions
                </button>
              </li>
            ))}
          </ul>
          {more && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void open("invoices", invoices.length)}
            >
              More invoices
            </button>
          )}
          {history && (
            <section aria-label="Transaction history">
              <h3>Transactions</h3>
              <ul>
                {history.items.map((item) => (
                  <li key={item.id}>
                    {item.occurredAt.slice(0, 10)} · {item.currency} {item.amountMinor} ·{" "}
                    {item.status}
                  </li>
                ))}
                {history.reversals.map((item) => (
                  <li key={item.id}>
                    Reversal · {item.occurredAt.slice(0, 10)} · {item.amountMinor}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}
