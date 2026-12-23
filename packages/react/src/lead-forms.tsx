import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

function validEndpoint(endpoint: string) {
  return (
    endpoint.startsWith("/") &&
    !endpoint.startsWith("//") &&
    new URL(endpoint, window.location.origin).origin === window.location.origin &&
    !endpoint.includes("?") &&
    !endpoint.includes("#")
  );
}

const display = z.object({
  title: z.string(),
  introduction: z.string(),
  nameLabel: z.string(),
  emailLabel: z.string(),
  messageLabel: z.string(),
});
const form = display.extend({
  id: z.uuid(),
  revision: z.int().nonnegative(),
  enabled: z.boolean(),
});
const formList = z.object({ items: z.array(form) });
type Form = z.infer<typeof form>;

/** Embed with a same-origin host route that calls handleLeadFormRequest. */
export function LeadForm({ endpoint }: { endpoint: string }) {
  const [config, setConfig] = useState<z.infer<typeof display>>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [pending, setPending] = useState<{
    submissionKey: string;
    name: string;
    email: string;
    message: string;
    website: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let active = true;
    setConfig(undefined);
    setError("");
    async function load() {
      try {
        if (!validEndpoint(endpoint)) {
          throw new Error("Invalid endpoint");
        }
        const response = await fetch(endpoint, {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(20_000),
        });
        if (!response.ok) {
          throw new Error("Unavailable");
        }
        const result = display.parse(await response.json());
        if (active) {
          setConfig(result);
        }
      } catch {
        if (active) {
          setError("This form is unavailable.");
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [endpoint, reload]);
  async function submit(input: NonNullable<typeof pending>) {
    if (busy || !validEndpoint(endpoint)) {
      return;
    }
    setBusy(true);
    setPending(input);
    setError("");
    try {
      const result = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (result.status === 202) {
        setSent(true);
        setPending(undefined);
        setName("");
        setEmail("");
        setMessage("");
        setWebsite("");
      } else if (result.status >= 400 && result.status < 500 && result.status !== 429) {
        setPending(undefined);
        setError("The submission was rejected. Check your entries or reload the form.");
      } else {
        setError("Submission could not be confirmed. Retry the same submission.");
      }
    } catch {
      setError("Submission could not be confirmed. Retry the same submission.");
    } finally {
      setBusy(false);
    }
  }
  if (!config) {
    return error ? (
      <p role="alert">
        {error}{" "}
        <button type="button" onClick={() => setReload((n) => n + 1)}>
          Retry form
        </button>
      </p>
    ) : (
      <p>Loading form…</p>
    );
  }
  if (sent) {
    return <p role="status">Your enquiry was received.</p>;
  }
  return (
    <form
      className="tc-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) {
          void submit({ submissionKey: crypto.randomUUID(), name, email, message, website });
        }
      }}
    >
      <h2>{config.title}</h2>
      <p>{config.introduction}</p>
      <label>
        {config.nameLabel}
        <input
          required
          maxLength={120}
          value={name}
          disabled={busy || Boolean(pending)}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
        />
      </label>
      <label>
        {config.emailLabel}
        <input
          required
          type="email"
          maxLength={254}
          value={email}
          disabled={busy || Boolean(pending)}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
        />
      </label>
      <label>
        {config.messageLabel}
        <textarea
          required
          maxLength={3000}
          value={message}
          disabled={busy || Boolean(pending)}
          onChange={(e) => setMessage(e.target.value)}
        />
      </label>
      <div hidden aria-hidden="true">
        <label>
          Website
          <input
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </label>
      </div>
      {pending ? (
        <button type="button" disabled={busy} onClick={() => void submit(pending)}>
          Retry same submission
        </button>
      ) : (
        <button type="submit" disabled={busy}>
          Send enquiry
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

const blank = () => ({
  id: crypto.randomUUID(),
  revision: 0,
  title: "",
  introduction: "",
  nameLabel: "Name",
  emailLabel: "Email",
  messageLabel: "Message",
  enabled: false,
});
export function LeadForms({
  canWrite,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<Form>>([]);
  const [draft, setDraft] = useState<Form>();
  const [pending, setPending] = useState<Form>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setItems([]);
    post("ListLeadForms", {}, formList, onDenied)
      .then((result) => {
        if (active) {
          setItems(result.items);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load forms.");
        }
      });
    return () => {
      active = false;
    };
  }, [reload, onDenied]);
  async function save(input: Form) {
    if (busy) {
      return;
    }
    setBusy(true);
    setPending(input);
    setError("");
    try {
      await post("SaveLeadForm", input, form, onDenied);
      setPending(undefined);
      setDraft(undefined);
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      if (error_ instanceof RequestError && error_.status < 500) {
        setPending(undefined);
        setError("Form changed or was rejected. Reload before editing.");
      } else {
        setError("Save could not be confirmed. Retry the same form or reload.");
      }
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (draft && !pending) {
      void save(draft);
    }
  }
  return (
    <section aria-label="Lead forms">
      <h2>Lead forms</h2>
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
      {canWrite && !draft && (
        <button type="button" onClick={() => setDraft(blank())}>
          Create lead form
        </button>
      )}
      {draft && (
        <form className="tc-editor" onSubmit={submit}>
          {(
            [
              ["title", "Form title", 200],
              ["introduction", "Introduction", 1000],
              ["nameLabel", "Name label", 100],
              ["emailLabel", "Email label", 100],
              ["messageLabel", "Message label", 100],
            ] as const
          ).map(([key, label, max]) => (
            <label key={key}>
              {label}
              <input
                required={key !== "introduction"}
                maxLength={max}
                value={draft[key]}
                disabled={busy || Boolean(pending)}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={draft.enabled}
              disabled={busy || Boolean(pending)}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            />
            Enabled
          </label>
          <button type="submit" disabled={busy || Boolean(pending)}>
            Save form
          </button>
          <button
            type="button"
            disabled={busy || Boolean(pending)}
            onClick={() => setDraft(undefined)}
          >
            Cancel
          </button>
        </form>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          {pending ? (
            <button type="button" disabled={busy} onClick={() => void save(pending)}>
              Retry same form
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraft(undefined);
                setError("");
                setReload((n) => n + 1);
              }}
            >
              Reload forms
            </button>
          )}
        </p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <p>
              {item.title} · {item.enabled ? "Enabled" : "Disabled"}
            </p>
            <p>Form ID: {item.id}</p>
            {canWrite && !draft && (
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setDraft(item);
                }}
              >
                Edit form
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
