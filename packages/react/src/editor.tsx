import { useId, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { contact, post, RequestError, type Contact } from "./api.ts";

interface Props {
  person?: Contact;
  onReload: () => void;
  onMissing: () => void;
  onCancel: () => void;
  onSaved: (person: Contact) => void;
  onUncertain: () => void;
  onDenied: () => void;
}
const address = z.email().max(254);

export function Editor({
  person,
  onReload,
  onMissing,
  onCancel,
  onSaved,
  onUncertain,
  onDenied,
}: Props) {
  const [name, setName] = useState(person?.name ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [status, setStatus] = useState<string>(person?.status ?? "lead");
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const busy = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const id = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    const draft = { name: name.trim(), email: email.trim().toLowerCase(), status };
    const issues = {
      name: draft.name ? undefined : "Enter a name.",
      email: address.safeParse(draft.email).success ? undefined : "Enter a valid email address.",
    };
    setErrors(issues);
    if (issues.name || issues.email) {
      (issues.name ? nameField : emailField).current?.focus();
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      const saved = person
        ? await post(
            "UpdateContact",
            { ...draft, id: person.id, revision: person.revision },
            contact,
            onDenied,
          )
        : await post("CreateContact", draft, contact, onDenied);
      onSaved(saved);
    } catch (error) {
      if (error instanceof RequestError && (error.status === 401 || error.status === 403)) return;
      if (error instanceof RequestError && error.reason === "EMAIL_IN_USE") {
        busy.current = false;
        setSaving(false);
        setErrors({ email: "A contact already uses this email address." });
        emailField.current?.focus();
        return;
      }
      if (person && error instanceof RequestError) {
        if (error.status === 404) {
          onMissing();
          return;
        }
        if (error.reason === "STALE_REVISION") {
          setSaving(false);
          setStale(true);
          return;
        }
      }
      onUncertain();
    }
  }
  return (
    <form className="tc-editor" autoComplete="off" noValidate onSubmit={(e) => void submit(e)}>
      <label htmlFor={id + "name"}>Name</label>
      <input
        id={id + "name"}
        autoFocus
        ref={nameField}
        readOnly={saving || stale}
        required
        value={name}
        maxLength={160}
        onChange={(e) => setName(e.target.value)}
        aria-invalid={!!errors.name}
        aria-describedby={errors.name ? id + "name-error" : undefined}
      />
      {errors.name ? (
        <p id={id + "name-error"} role="alert">
          {errors.name}
        </p>
      ) : null}
      <label htmlFor={id + "email"}>Primary email</label>
      <input
        id={id + "email"}
        ref={emailField}
        readOnly={saving || stale}
        required
        type="email"
        value={email}
        maxLength={254}
        onChange={(e) => setEmail(e.target.value)}
        aria-invalid={!!errors.email}
        aria-describedby={errors.email ? id + "email-error" : undefined}
      />
      {errors.email ? (
        <p id={id + "email-error"} role="alert">
          {errors.email}
        </p>
      ) : null}
      <label htmlFor={id + "status"}>Status</label>
      <select
        id={id + "status"}
        value={status}
        disabled={saving || stale}
        onChange={(e) => setStatus(e.target.value)}
      >
        <option value="lead">Lead</option>
        <option value="customer">Customer</option>
      </select>
      {stale ? (
        <p role="alert">
          This contact changed. Copy any details you want to keep. Reloading will discard your
          draft.
        </p>
      ) : null}
      <div className="tc-actions">
        <button className="tc-primary" type="submit" disabled={saving || stale}>
          {saving ? "Saving…" : "Save contact"}
        </button>
        {stale ? (
          <button type="button" onClick={onReload}>
            Reload current contact
          </button>
        ) : (
          <button type="button" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
