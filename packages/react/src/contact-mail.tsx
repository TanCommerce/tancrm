import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { post, RequestError, type Contact } from "./api.ts";

const mail = z.object({
  id: z.uuid(),
  contactId: z.uuid(),
  kind: z.enum(["transactional", "marketing"]),
  purpose: z.string(),
  subject: z.string(),
  state: z.string(),
  attempts: z.int(),
  createdAt: z.string(),
  reason: z.string().optional(),
  receipt: z.string().optional(),
});
const pageSchema = z.object({ items: z.array(mail), hasMore: z.boolean() });
type Mail = z.infer<typeof mail>;
type Input = {
  contactId: string;
  contactRevision: number;
  requestKey: string;
  kind: "transactional" | "marketing";
  purpose: string;
  subject: string;
  body: string;
};

export function ContactMail({
  person,
  canWrite,
  configured,
  onDenied,
}: {
  person: Contact;
  canWrite: boolean;
  configured: boolean;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Mail[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [composing, setComposing] = useState(false);
  const [kind, setKind] = useState<Input["kind"]>("transactional");
  const [purpose, setPurpose] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState<Input>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    post("ListContactMail", { contactId: person.id, limit: 25 }, pageSchema, onDenied)
      .then((page) => {
        if (active) {
          setItems(page.items);
          setHasMore(page.hasMore);
        }
      })
      .catch(() => {
        if (active) setError("Could not load mail history.");
      });
    return () => {
      active = false;
    };
  }, [person.id, reload, onDenied]);

  async function submit(input: Input) {
    if (busy) return;
    setBusy(true);
    setPending(input);
    setError("");
    try {
      await post("ScheduleContactMail", input, mail, onDenied);
      setPending(undefined);
      setComposing(false);
      setPurpose("");
      setSubject("");
      setBody("");
      setReload((n) => n + 1);
    } catch (cause) {
      if (cause instanceof RequestError && (cause.status === 401 || cause.status === 403)) return;
      if (cause instanceof RequestError && cause.status === 501) {
        setPending(undefined);
        setError("Mail service is unavailable. Contact an administrator.");
      } else if (cause instanceof RequestError && cause.status < 500) {
        setPending(undefined);
        setError("Message was not queued. Check the contact, consent and mail configuration.");
      } else setError("The response is uncertain. Retry the same message to check its status.");
    } finally {
      setBusy(false);
    }
  }
  function compose(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    void submit({
      contactId: person.id,
      contactRevision: person.revision,
      requestKey: crypto.randomUUID(),
      kind,
      purpose: purpose.trim(),
      subject: subject.trim(),
      body: body.trim(),
    });
  }
  async function more() {
    if (busy) return;
    setBusy(true);
    try {
      const page = await post(
        "ListContactMail",
        { contactId: person.id, offset: items.length, limit: 25 },
        pageSchema,
        onDenied,
      );
      setItems((prior) => [...prior, ...page.items]);
      setHasMore(page.hasMore);
    } catch {
      setError("Could not load more mail history.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Contact mail">
      <h3>Contact mail</h3>
      {!configured ? <p>Mail service is unavailable. Contact an administrator.</p> : null}
      {canWrite && configured && !composing ? (
        <button
          type="button"
          onClick={() => {
            setComposing(true);
            setError("");
          }}
        >
          Compose message
        </button>
      ) : null}
      {canWrite && configured && composing ? (
        <form className="tc-editor" onSubmit={compose}>
          <label>
            Message type
            <select
              value={kind}
              disabled={Boolean(pending)}
              onChange={(event) => setKind(event.target.value as Input["kind"])}
            >
              <option value="transactional">Transactional</option>
              <option value="marketing">Marketing</option>
            </select>
          </label>
          <label>
            Purpose{" "}
            <input
              required
              maxLength={64}
              value={purpose}
              disabled={Boolean(pending)}
              onChange={(event) => setPurpose(event.target.value)}
            />
          </label>
          <label>
            Subject{" "}
            <input
              required
              maxLength={200}
              value={subject}
              disabled={Boolean(pending)}
              onChange={(event) => setSubject(event.target.value)}
            />
          </label>
          <label>
            Message{" "}
            <textarea
              required
              maxLength={32768}
              value={body}
              disabled={Boolean(pending)}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          {pending ? (
            <button type="button" disabled={busy} onClick={() => void submit(pending)}>
              Retry same message
            </button>
          ) : (
            <button type="submit" disabled={busy}>
              Queue message
            </button>
          )}
          {!pending ? (
            <button
              type="button"
              onClick={() => {
                setComposing(false);
                setError("");
              }}
            >
              Cancel
            </button>
          ) : null}
        </form>
      ) : null}
      <ul aria-label="Mail history">
        {items.map((item) => (
          <li key={item.id}>
            <strong>{item.subject}</strong> · <span>{item.state}</span> · {item.kind} ·{" "}
            {item.createdAt}
            {item.reason ? <> · {item.reason}</> : null}
          </li>
        ))}
      </ul>
      {hasMore ? (
        <button type="button" disabled={busy} onClick={() => void more()}>
          More mail history
        </button>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {error && !pending ? (
        <button
          type="button"
          onClick={() => {
            setError("");
            setReload((n) => n + 1);
          }}
        >
          Reload mail history
        </button>
      ) : null}
    </section>
  );
}
