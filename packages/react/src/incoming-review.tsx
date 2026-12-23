import { useEffect, useState } from "react";
import { z } from "zod";
import { post, RequestError, results } from "./api.ts";
import type { Contact } from "./api.ts";

const item = z.object({
  id: z.uuid(),
  sourceId: z.string(),
  summary: z.string(),
  receivedAt: z.string(),
  reason: z.string(),
});
const page = z.object({ items: z.array(item), hasMore: z.boolean() });
const detailSchema = item.extend({ email: z.string().optional() });
const decision = z.object({
  id: z.uuid(),
  disposition: z.enum(["linked", "dismissed", "pending"]),
});
export function IncomingReview({
  canWrite,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<z.infer<typeof item>>>([]);
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<z.infer<typeof detailSchema>>();
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<Array<Contact>>([]);
  const [chosen, setChosen] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setItems([]);
    setSelected(undefined);
    setDetail(undefined);
    setContacts([]);
    setChosen("");
    setError("");
    post("ListIncoming", { offset: 0, limit: 25 }, page, onDenied)
      .then((p) => {
        if (active) {
          setItems(p.items);
          setMore(p.hasMore);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load incoming enquiries.");
        }
      });
    return () => {
      active = false;
    };
  }, [reload, onDenied]);
  async function select(id: string) {
    setBusy(true);
    setSelected(undefined);
    setDetail(undefined);
    setContacts([]);
    setChosen("");
    setQuery("");
    setError("");
    try {
      setDetail(await post("GetIncoming", { id }, detailSchema, onDenied));
      setSelected(id);
    } catch {
      setError("Could not load the enquiry.");
    } finally {
      setBusy(false);
    }
  }
  async function loadMore() {
    setBusy(true);
    try {
      const p = await post("ListIncoming", { offset: items.length, limit: 25 }, page, onDenied);
      setItems((old) => [...old, ...p.items.filter((v) => !old.some((x) => x.id === v.id))]);
      setMore(p.hasMore);
    } catch {
      setError("Could not load more enquiries.");
    } finally {
      setBusy(false);
    }
  }
  async function search() {
    if (!query.trim()) {
      return;
    }
    setBusy(true);
    setError("");
    setChosen("");
    setContacts([]);
    try {
      const p = await post(
        "SearchContacts",
        { query: query.trim(), offset: 0, limit: 25 },
        results,
        onDenied,
      );
      setContacts(p.items);
    } catch {
      setError("Could not search contacts.");
    } finally {
      setBusy(false);
    }
  }
  async function resolve(action: "link" | "dismiss") {
    if (!selected || busy || (action === "link" && !chosen)) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post(
        "ResolveIncoming",
        { id: selected, action, ...(action === "link" ? { contactId: chosen } : null) },
        decision,
        onDenied,
      );
      setReload((n) => n + 1);
    } catch (error_) {
      if (!(error_ instanceof RequestError && (error_.status === 401 || error_.status === 403))) {
        setError("Decision could not be confirmed. Reload enquiries before retrying.");
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Incoming review">
      <h2>Incoming review</h2>
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
      <button type="button" disabled={busy} onClick={() => setReload((n) => n + 1)}>
        Reload enquiries
      </button>
      {error && <p role="alert">{error}</p>}
      <ul>
        {items.map((entry) => (
          <li key={entry.id}>
            <p>
              {entry.sourceId} · {entry.receivedAt}
            </p>
            <p>{entry.summary}</p>
            <button type="button" disabled={busy} onClick={() => void select(entry.id)}>
              Review enquiry
            </button>
          </li>
        ))}
      </ul>
      {more && (
        <button type="button" disabled={busy} onClick={() => void loadMore()}>
          More enquiries
        </button>
      )}
      {selected && (
        <section aria-label="Review decision">
          <h3>Review decision</h3>
          {detail?.email && <p>Submitted email: {detail.email}</p>}
          <p>Confirm the contact independently before linking this enquiry.</p>
          {canWrite && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void search();
                }}
              >
                <label>
                  Find contact
                  <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={160} />
                </label>
                <button type="submit" disabled={busy || !query.trim()}>
                  Find
                </button>
              </form>
              <ul>
                {contacts.map((contact) => (
                  <li key={contact.id}>
                    <label>
                      <input
                        type="radio"
                        name="review-contact"
                        checked={chosen === contact.id}
                        onChange={() => setChosen(contact.id)}
                      />
                      {contact.name} · {contact.email}
                    </label>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={busy || !chosen} onClick={() => void resolve("link")}>
                Link selected contact
              </button>
              <button type="button" disabled={busy} onClick={() => void resolve("dismiss")}>
                Dismiss enquiry
              </button>
            </>
          )}
        </section>
      )}
    </section>
  );
}
