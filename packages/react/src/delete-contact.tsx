import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";
import type { Contact } from "./api.ts";

const result = z.object({
  id: z.uuid(),
  revision: z.int().positive(),
  deletedAt: z.iso.datetime({ offset: true }),
});

export function DeleteContact({
  person,
  onDeleted,
  onReload,
  onDenied,
}: {
  person: Contact;
  onDeleted: () => void;
  onReload: () => void;
  onDenied: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    if (confirm) {
      cancel.current?.focus();
    } else if (restore.current) {
      restore.current = false;
      trigger.current?.focus();
    }
  }, [confirm]);

  function close() {
    restore.current = true;
    setConfirm(false);
    setError("");
  }
  async function remove() {
    if (pending.current) {
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      await post("DeleteContact", { id: person.id, revision: person.revision }, result, onDenied);
      onDeleted();
    } catch (failure) {
      if (failure instanceof RequestError && (failure.status === 401 || failure.status === 403)) {
        return;
      }
      setError(
        failure instanceof RequestError && failure.reason === "STALE_REVISION"
          ? "This contact changed. Reload before deleting."
          : "Deletion could not be confirmed. Reload the directory before trying again.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return confirm ? (
    <div
      className="tc-confirm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="tc-delete-title"
      aria-describedby="tc-delete-description"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          close();
        }
        if (event.key === "Tab" && !event.shiftKey && document.activeElement === submit.current) {
          event.preventDefault();
          cancel.current?.focus();
        }
        if (event.key === "Tab" && event.shiftKey && document.activeElement === cancel.current) {
          event.preventDefault();
          (error ? cancel.current : submit.current)?.focus();
        }
      }}
    >
      <h2 id="tc-delete-title">Delete contact</h2>
      <p id="tc-delete-description">
        This removes the contact from the directory, revokes linked access and preserves private
        history.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      <div className="tc-actions">
        <button ref={cancel} type="button" disabled={busy} onClick={close}>
          Cancel deletion
        </button>
        {error ? (
          <button type="button" onClick={onReload}>
            Reload directory
          </button>
        ) : (
          <button
            ref={submit}
            type="button"
            className="tc-danger"
            disabled={busy}
            onClick={() => void remove()}
          >
            {busy ? "Deleting…" : "Confirm deletion"}
          </button>
        )}
      </div>
    </div>
  ) : (
    <button ref={trigger} type="button" className="tc-danger" onClick={() => setConfirm(true)}>
      Delete contact
    </button>
  );
}
