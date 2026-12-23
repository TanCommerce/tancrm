import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const base = { id: z.uuid(), contactId: z.uuid(), body: z.string(), occurredAt: z.string() };
const note = z.object({ ...base, kind: z.literal("note"), actor: z.string() });
const entry = z.discriminatedUnion("kind", [
  note,
  z.object({ ...base, kind: z.literal("business"), actor: z.string(), eventType: z.string() }),
  z.object({
    ...base,
    kind: z.literal("activity"),
    sourceId: z.string(),
    activityKind: z.string(),
  }),
]);
const page = z.object({ items: z.array(entry), hasMore: z.boolean() });
type Entry = z.infer<typeof entry>;

export function ContactTimeline({
  contactId,
  canWrite,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<Entry>>([]);
  const [hasMore, setHasMore] = useState(false);
  const [body, setBody] = useState("");
  const [pending, setPending] = useState<{ contactId: string; noteKey: string; body: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setItems([]);
    setError("");
    post("GetContactTimeline", { contactId, offset: 0, limit: 25 }, page, onDenied)
      .then((result) => {
        if (active) {
          setItems(result.items);
          setHasMore(result.hasMore);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load the timeline.");
        }
      });
    return () => {
      active = false;
    };
  }, [contactId, reload, onDenied]);

  async function more() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await post(
        "GetContactTimeline",
        { contactId, offset: items.length, limit: 25 },
        page,
        onDenied,
      );
      setItems((prior) => [
        ...prior,
        ...result.items.filter((item) => !prior.some((old) => old.id === item.id)),
      ]);
      setHasMore(result.hasMore);
    } catch (error_) {
      if (!(error_ instanceof RequestError && (error_.status === 401 || error_.status === 403))) {
        setError("Could not load more activity. Reload the timeline.");
      }
    } finally {
      setBusy(false);
    }
  }
  async function save(input: { contactId: string; noteKey: string; body: string }) {
    if (busy) {
      return;
    }
    setBusy(true);
    setPending(input);
    setError("");
    try {
      await post("CreateContactNote", input, note, onDenied);
      setPending(undefined);
      setBody("");
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      if (error_ instanceof RequestError && error_.status < 500) {
        setPending(undefined);
        setError("The note was rejected. Reload the timeline before editing.");
        return;
      }
      setError("The note result is uncertain. Retry the same note safely or reload the timeline.");
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (body.trim() && !pending) {
      void save({ contactId, noteKey: crypto.randomUUID(), body: body.trim() });
    }
  }
  return (
    <section aria-label="Contact timeline">
      <h3>Contact timeline</h3>
      {canWrite && (
        <form className="tc-editor" onSubmit={submit}>
          <label>
            Internal note
            <textarea
              value={body}
              maxLength={4000}
              disabled={busy || Boolean(pending)}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || Boolean(pending) || !body.trim()}>
            Add internal note
          </button>
        </form>
      )}
      {error && (
        <p role="alert">
          {error}
          {pending ? (
            <button type="button" disabled={busy} onClick={() => void save(pending)}>
              Retry same note
            </button>
          ) : (
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              Reload timeline
            </button>
          )}
        </p>
      )}
      <ol>
        {items.map((item) => (
          <li key={item.kind + item.id}>
            <p>
              <time dateTime={item.occurredAt}>{new Date(item.occurredAt).toLocaleString()}</time>
              {" · "}
              {item.kind === "note"
                ? "Internal note by " + item.actor
                : item.kind === "business"
                  ? "Business activity by " + item.actor
                  : item.activityKind + " from " + item.sourceId}
              {item.contactId !== contactId ? " · Merged contact " + item.contactId : ""}
            </p>
            <p>{item.body}</p>
          </li>
        ))}
      </ol>
      {hasMore && (
        <button type="button" disabled={busy} onClick={() => void more()}>
          More activity
        </button>
      )}
    </section>
  );
}
