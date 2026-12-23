import { useState } from "react";
import type { FormEvent } from "react";
import { contactListPreferences, post, RequestError } from "./api.ts";
import type { ContactListPreferences } from "./api.ts";

export function ContactListSettings({
  settings,
  onCancel,
  onSaved,
  onDenied,
  onReload,
  onUncertain,
}: {
  settings: ContactListPreferences;
  onCancel: () => void;
  onSaved: () => void;
  onDenied: () => void;
  onReload: () => void;
  onUncertain: () => void;
}) {
  const [columns, setColumns] = useState(settings.columns);
  const [field, setField] = useState(settings.sort.field);
  const [dir, setDir] = useState(settings.sort.dir);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  function toggle(column: "email" | "status") {
    setColumns((current) =>
      current.includes(column) ? current.filter((c) => c !== column) : [...current, column],
    );
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || stale) {
      return;
    }
    setBusy(true);
    try {
      await post(
        "UpdateContactListPreferences",
        { columns, sort: { field, dir }, revision: settings.revision },
        contactListPreferences,
        onDenied,
      );
      onSaved();
    } catch (error) {
      if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
        return;
      }
      if (error instanceof RequestError && error.status === 409) {
        setStale(true);
      } else {
        onUncertain();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="tc-editor" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy || stale}>
        <legend>Visible columns</legend>
        <label className="tc-check">
          <input type="checkbox" checked disabled readOnly /> Name
        </label>
        {(["email", "status"] as const).map((column) => (
          <label className="tc-check" key={column}>
            <input
              type="checkbox"
              checked={columns.includes(column)}
              onChange={() => toggle(column)}
            />
            {column === "email" ? "Primary email" : "Status"}
          </label>
        ))}
      </fieldset>
      <label>
        Sort by
        <select
          value={field}
          disabled={busy || stale}
          onChange={(event) => setField(event.target.value as typeof field)}
        >
          <option value="id">Default order</option>
          <option value="name">Name</option>
          <option value="email">Primary email</option>
          <option value="status">Status</option>
        </select>
      </label>
      <label>
        Sort direction
        <select
          value={dir}
          disabled={busy || stale}
          onChange={(event) => setDir(event.target.value as typeof dir)}
        >
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </label>
      {stale ? <p role="alert">Preferences changed. Reload before saving.</p> : null}
      <div className="tc-actions">
        <button type="submit" disabled={busy || stale}>
          Save list preferences
        </button>
        {stale ? (
          <button type="button" onClick={onReload}>
            Reload preferences
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
