import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const stateSchema = z.object({
  suppressed: z.boolean(),
  version: z.string(),
  revision: z.int().nonnegative(),
  inherited: z.array(z.uuid()),
});
const eventSchema = z.object({
  id: z.uuid(),
  suppressed: z.boolean(),
  revision: z.int().positive(),
  actor: z.string(),
  recordedAt: z.string(),
  evidenceRef: z.string(),
});
const historySchema = z.object({ items: z.array(eventSchema), hasMore: z.boolean() });
type State = z.infer<typeof stateSchema>;
type Event = z.infer<typeof eventSchema>;

export function ContactMailSuppression({
  contactId,
  canWrite,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [state, setState] = useState<State>();
  const [history, setHistory] = useState<Array<Event>>([]);
  const [hasMore, setHasMore] = useState(false);
  const [evidence, setEvidence] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setState(undefined);
    setHistory([]);
    setError("");
    setEvidence("");
    setReviewed(false);
    Promise.all([
      post("GetContactMailSuppression", { contactId }, stateSchema, onDenied),
      post("ListContactMailSuppression", { contactId, limit: 25 }, historySchema, onDenied),
    ])
      .then(([current, page]) => {
        if (active) {
          setState(current);
          setHistory(page.items);
          setHasMore(page.hasMore);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load mail preferences.");
        }
      });
    return () => {
      active = false;
    };
  }, [contactId, reload, onDenied]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      !state ||
      busy ||
      !evidence.trim() ||
      (state.suppressed && state.inherited.length && !reviewed)
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post(
        "SetContactMailSuppression",
        {
          contactId,
          suppressed: !state.suppressed,
          eventKey: crypto.randomUUID(),
          evidenceRef: evidence.trim(),
          version: state.version,
          reviewedInherited: state.suppressed ? state.inherited : [],
        },
        stateSchema,
        onDenied,
      );
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      setError("The change could not be confirmed. Reload to check the current preference.");
      setState(undefined);
    } finally {
      setBusy(false);
    }
  }
  async function more() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const page = await post(
        "ListContactMailSuppression",
        { contactId, offset: history.length, limit: 25 },
        historySchema,
        onDenied,
      );
      setHistory((prior) => [...prior, ...page.items]);
      setHasMore(page.hasMore);
    } catch {
      setError("Could not load more preference history.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Mail preference">
      <h3>Mail preference</h3>
      {state ? <p>{state.suppressed ? "Do not email" : "Mail not suppressed"}</p> : null}
      {state && canWrite ? (
        <form className="tc-editor" onSubmit={(event) => void save(event)}>
          <label>
            Evidence reference
            <input
              value={evidence}
              maxLength={128}
              onChange={(event) => setEvidence(event.target.value)}
              required
            />
          </label>
          {state.suppressed && state.inherited.length ? (
            <label>
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(event) => setReviewed(event.target.checked)}
              />
              I reviewed the merged contact&apos;s suppression decisions
            </label>
          ) : null}
          <button
            type="submit"
            disabled={
              busy ||
              !evidence.trim() ||
              Boolean(state.suppressed && state.inherited.length && !reviewed)
            }
          >
            {state.suppressed ? "Clear mail suppression" : "Suppress mail"}
          </button>
        </form>
      ) : null}
      {history.length ? (
        <ul aria-label="Mail preference history">
          {history.map((item) => (
            <li key={item.id}>
              {item.suppressed ? "Suppressed" : "Cleared"} by {item.actor} at {item.recordedAt} (
              {item.evidenceRef})
            </li>
          ))}
        </ul>
      ) : null}
      {hasMore ? (
        <button type="button" disabled={busy} onClick={() => void more()}>
          More preference history
        </button>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {error ? (
        <button type="button" onClick={() => setReload((n) => n + 1)}>
          Reload mail preference
        </button>
      ) : null}
    </section>
  );
}
