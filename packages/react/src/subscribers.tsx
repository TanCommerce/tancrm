import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, results, RequestError } from "./api.ts";

const list = z.object({
  items: z.array(z.object({ id: z.uuid(), name: z.string(), email: z.string() })),
  hasMore: z.boolean(),
  total: z.int(),
});
const segments = z.array(z.object({ id: z.uuid(), name: z.string() }));
const csv = z.object({ csv: z.string(), count: z.int() });
const event = z.object({ id: z.uuid() });
type Decision = "granted" | "declined" | "withdrawn";

export function Subscribers({
  canWrite,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [purpose, setPurpose] = useState("newsletter");
  const [segment, setSegment] = useState("");
  const [saved, setSaved] = useState<z.infer<typeof segments>>([]);
  const [page, setPage] = useState<z.infer<typeof list>>();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<z.infer<typeof results>["items"]>([]);
  const [contactId, setContactId] = useState("");
  const [decision, setDecision] = useState<Decision>("granted");
  const [evidence, setEvidence] = useState("");
  const [attest, setAttest] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let current = true;
    void post("ListSegments", {}, segments, onDenied)
      .then((v) => {
        if (current) {
          setSaved(v);
        }
      })
      .catch(() => {
        if (current) {
          setMessage("Could not load segments.");
        }
      });
    return () => {
      current = false;
    };
  }, [onDenied]);
  const filter = () => ({ purpose, ...(segment ? { segmentId: segment } : null) });
  async function load(offset = 0) {
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await post("GetSubscribers", { ...filter(), offset }, list, onDenied);
      setPage((prior) =>
        offset && prior ? { ...result, items: [...prior.items, ...result.items] } : result,
      );
    } catch {
      setMessage("Could not load subscribers.");
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const data = await post("ExportSubscribers", filter(), csv, onDenied);
      const url = URL.createObjectURL(new Blob([data.csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "tancrm-subscribers.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Exported " + data.count + " subscribers.");
    } catch {
      setMessage("Could not export subscribers.");
    } finally {
      setBusy(false);
    }
  }
  async function search(e: FormEvent) {
    e.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setContactId("");
    setAttest(false);
    try {
      setMatches((await post("SearchContacts", { query, limit: 25 }, results, onDenied)).items);
    } catch {
      setMessage("Could not search contacts.");
    } finally {
      setBusy(false);
    }
  }
  async function record(e: FormEvent) {
    e.preventDefault();
    if (busy || !attest) {
      return;
    }
    const contact = matches.find((c) => c.id === contactId);
    if (!contact?.email) {
      return;
    }
    const payload = pending ?? {
      contactId,
      email: contact.email,
      eventKey: crypto.randomUUID(),
      purpose,
      channel: "email",
      decision,
      occurredAt: new Date().toISOString(),
      evidenceRef: evidence,
    };
    setPending(payload);
    setBusy(true);
    setMessage("");
    try {
      await post("RecordSubscriberConsent", payload, event, onDenied);
      setPending(undefined);
      setEvidence("");
      setAttest(false);
      setPage(undefined);
      setMessage("Consent recorded.");
    } catch (error) {
      if (error instanceof RequestError && error.status >= 400 && error.status < 500) {
        setPending(undefined);
        setMessage("The consent event was rejected. Check the contact and evidence.");
      } else {
        setMessage("Consent could not be confirmed. Retry the same event.");
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Subscribers">
      <h2>Subscribers</h2>
      {message && <p role="status">{message}</p>}
      <label>
        Purpose
        <input
          required
          value={purpose}
          disabled={busy || !!pending}
          onChange={(e) => {
            setPurpose(e.target.value);
            setPage(undefined);
          }}
        />
      </label>
      <label>
        Segment
        <select
          value={segment}
          onChange={(e) => {
            setSegment(e.target.value);
            setPage(undefined);
          }}
        >
          <option value="">All eligible contacts</option>
          {saved.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={busy || !purpose} onClick={() => void load()}>
        List subscribers
      </button>
      <button type="button" disabled={busy || !purpose} onClick={() => void download()}>
        Export subscribers
      </button>
      {page && (
        <section aria-label="Subscriber results">
          <p>{page.total} eligible subscribers.</p>
          <ul>
            {page.items.map((p) => (
              <li key={p.id}>
                {p.name} · {p.email}
              </li>
            ))}
          </ul>
          {page.hasMore && (
            <button type="button" disabled={busy} onClick={() => void load(page.items.length)}>
              More subscribers
            </button>
          )}
        </section>
      )}
      {canWrite && (
        <>
          <form onSubmit={(e) => void search(e)}>
            <label>
              Find contact
              <input required value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <button type="submit" disabled={busy || !!pending}>
              Search contacts
            </button>
          </form>
          <form onSubmit={(e) => void record(e)}>
            <fieldset disabled={busy || !!pending}>
              <legend>Record consent</legend>
              <label>
                Contact
                <select
                  required
                  value={contactId}
                  onChange={(e) => {
                    setContactId(e.target.value);
                    setAttest(false);
                  }}
                >
                  <option value="">Choose contact</option>
                  {matches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.email}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Decision
                <select value={decision} onChange={(e) => setDecision(e.target.value as Decision)}>
                  <option value="granted">Granted</option>
                  <option value="declined">Declined</option>
                  <option value="withdrawn">Withdrawn</option>
                </select>
              </label>
              <label>
                Evidence reference
                <input required value={evidence} onChange={(e) => setEvidence(e.target.value)} />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={attest}
                  onChange={(e) => setAttest(e.target.checked)}
                />
                I verified this consent evidence
              </label>
              <button type="submit" disabled={!attest || !contactId}>
                Record consent
              </button>
            </fieldset>
          </form>
          {pending && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void record({ preventDefault() {} } as FormEvent)}
            >
              Retry consent
            </button>
          )}
        </>
      )}
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
    </section>
  );
}
