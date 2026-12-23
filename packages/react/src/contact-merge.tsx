import { useState } from "react";
import type { FormEvent } from "react";
import { mergePreview, mergeResult, post, RequestError, results } from "./api.ts";
import type { Contact } from "./api.ts";

export function ContactMerge({
  primary,
  onCancel,
  onDone,
  onDenied,
}: {
  primary: Contact;
  onCancel: () => void;
  onDone: () => void;
  onDenied: () => void;
}) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Array<Contact>>([]);
  const [preview, setPreview] = useState<ReturnType<typeof mergePreview.parse>>();
  const [secondaryId, setSecondaryId] = useState<string>();
  const [state, setState] = useState<
    "ready" | "busy" | "stale" | "uncertain" | "missing" | "error"
  >("ready");
  async function search(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) {
      return;
    }
    setState("busy");
    try {
      const found = await post(
        "SearchContacts",
        { query: query.trim(), limit: 25 },
        results,
        onDenied,
      );
      setMatches(found.items.filter((person) => person.id !== primary.id));
      setState("ready");
    } catch {
      setMatches([]);
      setState("error");
    }
  }
  async function select(id: string) {
    setState("busy");
    setSecondaryId(id);
    try {
      const next = await post(
        "PreviewContactMerge",
        { primaryId: primary.id, secondaryId: id },
        mergePreview,
        onDenied,
      );
      setPreview(next);
      setMatches([]);
      setState("ready");
    } catch {
      setPreview(undefined);
      setState("error");
    }
  }
  async function confirm() {
    if (!preview || state !== "ready") {
      return;
    }
    setState("busy");
    try {
      await post(
        "ConfirmContactMerge",
        {
          primaryId: preview.primaryId,
          secondaryId: preview.secondaryId,
          primaryRevision: preview.primaryRevision,
          secondaryRevision: preview.secondaryRevision,
          previewHash: preview.previewHash,
        },
        mergeResult,
        onDenied,
      );
      onDone();
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        setState("stale");
      } else {
        setState("uncertain");
      }
    }
  }
  async function check() {
    if (!secondaryId) {
      return;
    }
    setState("busy");
    try {
      await post("GetContactMergeReceipt", { secondaryId }, mergeResult, onDenied);
      onDone();
    } catch (error) {
      setState(error instanceof RequestError && error.status === 404 ? "missing" : "uncertain");
    }
  }
  return (
    <section aria-label="Contact merge">
      <p>Primary contact: {primary.name}</p>
      {preview ? (
        <>
          <h2>Review merge</h2>
          <p>
            The primary contact keeps its existing values. Source access will be revoked and consent
            stays with the source.
          </p>
          <ul>
            {preview.fields.map((field) => (
              <li key={field.field}>
                {field.field} · {field.action === "fill" ? "Fill blank" : "Keep primary"} ·{" "}
                {JSON.stringify(field.primary)} → {JSON.stringify(field.secondary)}
              </li>
            ))}
          </ul>
          <p>
            {preview.companyLinks} source company relationships and {preview.sourceTags} active
            source tags will be consolidated. {preview.sourceIdentityLinks} identity links and{" "}
            {preview.sourcePortalGrants} portal grants will be revoked.
          </p>
          {state === "ready" || state === "busy" ? (
            <button type="button" disabled={state === "busy"} onClick={() => void confirm()}>
              Confirm merge
            </button>
          ) : null}
        </>
      ) : (
        <>
          <form onSubmit={(event) => void search(event)}>
            <label>
              Find duplicate contact
              <input
                value={query}
                maxLength={160}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <button type="submit" disabled={state === "busy"}>
              Search duplicates
            </button>
          </form>
          <ul>
            {matches.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  disabled={state === "busy"}
                  onClick={() => void select(person.id)}
                >
                  {person.name} {person.email}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {state === "stale" ? (
        <p role="alert">Contacts changed. Preview again before merging.</p>
      ) : null}
      {state === "uncertain" ? (
        <p role="alert">The merge result is uncertain. Check the receipt before continuing.</p>
      ) : null}
      {state === "missing" ? (
        <p role="status">No receipt was found. Preview again before confirming.</p>
      ) : null}
      {state === "error" ? <p role="alert">Unable to load the merge preview. Try again.</p> : null}
      <div className="tc-actions">
        {state === "uncertain" ? (
          <button type="button" onClick={() => void check()}>
            Check merge receipt
          </button>
        ) : null}
        {(state === "stale" || state === "missing") && secondaryId ? (
          <button type="button" onClick={() => void select(secondaryId)}>
            Preview again
          </button>
        ) : null}
        <button type="button" disabled={state === "busy"} onClick={onCancel}>
          Cancel merge
        </button>
      </div>
    </section>
  );
}
