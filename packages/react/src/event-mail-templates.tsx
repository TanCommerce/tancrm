import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const template = z.object({ subject: z.string(), body: z.string() });
const entry = z.object({
  event: z.string(),
  revision: z.int().nonnegative(),
  fields: z.array(z.string()),
  template,
});
export const eventMailTemplatesPage = z.object({ items: z.array(entry) });
type Entry = z.infer<typeof entry>;

export function EventMailTemplates({
  canWrite,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<Entry>>([]);
  const [selected, setSelected] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<z.infer<typeof template>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const current = items.find((item) => item.event === selected);
  function select(item: Entry) {
    setSelected(item.event);
    setSubject(item.template.subject);
    setBody(item.template.body);
    setPreview(undefined);
    setError("");
  }
  useEffect(() => {
    let active = true;
    post("ListEventMailTemplates", {}, eventMailTemplatesPage, onDenied)
      .then((page) => {
        if (!active) {
          return;
        }
        setItems(page.items);
        if (page.items[0]) {
          select(page.items[0]);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load mail templates.");
        }
      });
    return () => {
      active = false;
    };
  }, [reload, onDenied]);
  async function showPreview() {
    if (!current || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      setPreview(
        await post(
          "PreviewEventMailTemplate",
          { event: current.event, template: { subject, body } },
          template,
          onDenied,
        ),
      );
    } catch {
      setPreview(undefined);
      setError("The template contains invalid content or placeholders.");
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!current || busy || !canWrite) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await post(
        "SaveEventMailTemplate",
        {
          event: current.event,
          revision: current.revision,
          template: { subject, body },
        },
        entry,
        onDenied,
      );
      setItems((prior) => prior.map((item) => (item.event === saved.event ? saved : item)));
      setPreview(undefined);
    } catch (error_) {
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "The template changed. Reload before saving."
          : "The template could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Event mail templates">
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
      <h2>Event mail templates</h2>
      {current ? (
        <form className="tc-editor" onSubmit={(event) => void save(event)}>
          <label>
            Event
            <select
              value={selected}
              disabled={busy}
              onChange={(event) => {
                const item = items.find((value) => value.event === event.target.value);
                if (item) {
                  select(item);
                }
              }}
            >
              {items.map((item) => (
                <option key={item.event} value={item.event}>
                  {item.event}
                </option>
              ))}
            </select>
          </label>
          <p>Revision {current.revision}</p>
          <p>
            Available placeholders {current.fields.map((field) => "{{" + field + "}}").join(", ")}
          </p>
          <label>
            Template subject
            <input
              value={subject}
              maxLength={200}
              disabled={!canWrite || busy}
              onChange={(event) => {
                setSubject(event.target.value);
                setPreview(undefined);
              }}
              required
            />
          </label>
          <label>
            Template body
            <textarea
              value={body}
              maxLength={32_768}
              disabled={!canWrite || busy}
              onChange={(event) => {
                setBody(event.target.value);
                setPreview(undefined);
              }}
              required
            />
          </label>
          <button type="button" disabled={busy} onClick={() => void showPreview()}>
            Preview with example data
          </button>
          {canWrite ? (
            <button type="submit" disabled={busy}>
              Save template
            </button>
          ) : null}
        </form>
      ) : null}
      {preview ? (
        <section aria-label="Template preview">
          <h3>{preview.subject}</h3>
          <pre>{preview.body}</pre>
        </section>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {error ? (
        <button type="button" onClick={() => setReload((n) => n + 1)}>
          Reload templates
        </button>
      ) : null}
    </section>
  );
}
