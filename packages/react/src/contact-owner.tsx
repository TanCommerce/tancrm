import { useState } from "react";
import type { FormEvent } from "react";
import { contact, post, RequestError } from "./api.ts";
import type { Contact } from "./api.ts";

export function ContactOwner({
  person,
  canAssign,
  onReload,
  onDenied,
  onUncertain,
}: {
  person: Contact;
  canAssign: boolean;
  onReload: () => void;
  onDenied: () => void;
  onUncertain: () => void;
}) {
  const [ownerRef, setOwnerRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  async function assign(ref: string | null) {
    if (busy || stale) {
      return;
    }
    setBusy(true);
    try {
      await post(
        "SetContactOwner",
        { id: person.id, revision: person.revision, ownerRef: ref },
        contact,
        onDenied,
      );
      onReload();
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
  function submit(event: FormEvent) {
    event.preventDefault();
    if (ownerRef.trim()) {
      void assign(ownerRef.trim());
    }
  }
  return (
    <section aria-label="Contact ownership">
      <p>Staff owner: {person.ownerId ?? "Unassigned"}</p>
      {person.ownerAssignedAt ? (
        <p>
          Last changed {person.ownerAssignedAt} by {person.ownerAssignedBy}
        </p>
      ) : null}
      {canAssign ? (
        <form className="tc-editor" onSubmit={submit}>
          <label>
            Staff owner reference
            <input
              value={ownerRef}
              maxLength={128}
              disabled={busy || stale}
              onChange={(event) => setOwnerRef(event.target.value)}
              autoComplete="off"
            />
          </label>
          <div className="tc-actions">
            <button type="submit" disabled={busy || stale || !ownerRef.trim()}>
              Assign owner
            </button>
            {person.ownerId ? (
              <button type="button" disabled={busy || stale} onClick={() => void assign(null)}>
                Clear owner
              </button>
            ) : null}
            {stale ? (
              <button type="button" onClick={onReload}>
                Reload contact
              </button>
            ) : null}
          </div>
          {stale ? (
            <p role="alert">This contact changed. Reload before assigning an owner.</p>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
