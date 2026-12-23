import { eventMailTemplatesPage } from "./event-mail-templates.tsx";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";
import type { Contact } from "./api.ts";

const mail = z.object({
  id: z.uuid(),
  contactId: z.uuid(),
  kind: z.enum(["transactional", "marketing"]),
  purpose: z.string(),
  subject: z.string(),
  state: z.string(),
  attempts: z.int(),
  createdAt: z.string(),
  templateRevision: z.int().nonnegative().optional(),
  openObservations: z.int().nonnegative().optional(),
  lastObservedAt: z.string().optional(),
  reason: z.string().optional(),
  receipt: z.string().optional(),
});
const pageSchema = z.object({ items: z.array(mail), hasMore: z.boolean() });
type Mail = z.infer<typeof mail>;
type RawInput = {
  contactId: string;
  contactRevision: number;
  requestKey: string;
  kind: "transactional" | "marketing";
  purpose: string;
  subject: string;
  body: string;
};

type TemplateInput = Omit<RawInput, "subject" | "body"> & {
  templateRevision: number;
  content: string;
};
type Input = RawInput | TemplateInput;

export function ContactMail({
  person,
  canWrite,
  configured,
  templatesAvailable,
  onDenied,
}: {
  person: Contact;
  canWrite: boolean;
  configured: boolean;
  templatesAvailable: boolean;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<Mail>>([]);
  const [hasMore, setHasMore] = useState(false);
  const [composing, setComposing] = useState(false);
  const [kind, setKind] = useState<Input["kind"]>("transactional");
  const [purpose, setPurpose] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState<Input>();
  const [templateRevision, setTemplateRevision] = useState<number>();
  const [useTemplate, setUseTemplate] = useState(false);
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
        if (active) {
          setError("Could not load mail history.");
        }
      });
    return () => {
      active = false;
    };
  }, [person.id, reload, onDenied]);

  async function submit(input: Input) {
    if (busy) {
      return;
    }
    setBusy(true);
    setPending(input);
    setError("");
    try {
      await post(
        "templateRevision" in input ? "ScheduleTemplatedContactMail" : "ScheduleContactMail",
        input,
        mail,
        onDenied,
      );
      setPending(undefined);
      setComposing(false);
      setPurpose("");
      setSubject("");
      setBody("");
      setUseTemplate(false);
      setTemplateRevision(undefined);
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      if (error_ instanceof RequestError && error_.status === 501) {
        setPending(undefined);
        setError("Mail service is unavailable. Contact an administrator.");
      } else if (error_ instanceof RequestError && error_.status < 500) {
        setPending(undefined);
        setError("Message was not queued. Check the contact, consent and mail configuration.");
      } else {
        setError("The response is uncertain. Retry the same message to check its status.");
      }
    } finally {
      setBusy(false);
    }
  }
  function compose(event: FormEvent) {
    event.preventDefault();
    if (pending) {
      return;
    }
    const base = {
      contactId: person.id,
      contactRevision: person.revision,
      requestKey: crypto.randomUUID(),
      kind,
      purpose: purpose.trim(),
    };
    if (useTemplate && templateRevision !== undefined) {
      void submit({ ...base, templateRevision, content: body.trim() });
    } else if (!useTemplate) {
      void submit({ ...base, subject: subject.trim(), body: body.trim() });
    }
  }
  async function selectTemplate(enabled: boolean) {
    setUseTemplate(enabled);
    setTemplateRevision(undefined);
    if (!enabled) {
      return;
    }
    setBusy(true);
    try {
      const page = await post("ListEventMailTemplates", {}, eventMailTemplatesPage, onDenied);
      const item = page.items.find((entry) => entry.event === "contact-message");
      if (!item) {
        throw new Error("Missing template");
      }
      setTemplateRevision(item.revision);
    } catch {
      setUseTemplate(false);
      setError("Could not load the contact mail template.");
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
          {templatesAvailable ? (
            <label>
              <input
                type="checkbox"
                checked={useTemplate}
                disabled={busy || Boolean(pending)}
                onChange={(event) => void selectTemplate(event.target.checked)}
              />
              Use contact template
            </label>
          ) : null}
          {!useTemplate ? (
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
          ) : null}
          <label>
            Message{" "}
            <textarea
              required
              maxLength={32_768}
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
            <button
              type="submit"
              disabled={busy || (useTemplate && templateRevision === undefined)}
            >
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
            {item.openObservations !== undefined ? (
              <>
                {" "}
                · <span>Open observations {item.openObservations}</span>
              </>
            ) : null}
            {item.lastObservedAt ? <> · Last observed {item.lastObservedAt}</> : null}
            {item.templateRevision !== undefined ? (
              <> · Template revision {item.templateRevision}</>
            ) : null}
            {item.reason ? <> · {item.reason}</> : null}
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy} onClick={() => setReload((n) => n + 1)}>
        Refresh mail history
      </button>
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
