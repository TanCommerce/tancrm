import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post } from "./api.ts";

const grant = z.object({
  id: z.uuid(),
  contactId: z.uuid(),
  principalId: z.string(),
  state: z.enum(["active", "revoked"]),
});
const page = z.object({ items: z.array(grant), hasMore: z.boolean() });
export function ContactPortalGrants({
  contactId,
  canWrite,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<z.infer<typeof grant>>>([]);
  const [more, setMore] = useState(false);
  const [principal, setPrincipal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    post("ListPortalGrants", { contactId }, page, onDenied)
      .then((p) => {
        if (active) {
          setItems(p.items);
          setMore(p.hasMore);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load portal grants.");
        }
      });
    return () => {
      active = false;
    };
  }, [contactId, onDenied, refresh]);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post("CreatePortalGrant", { contactId, principalRef: principal }, grant, onDenied);
      setPrincipal("");
      setRefresh((n) => n + 1);
    } catch {
      setError("The host could not verify this principal or the grant is unavailable.");
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    if (!canWrite || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post("RevokePortalGrant", { id }, grant, onDenied);
      setRefresh((n) => n + 1);
    } catch {
      setError("Could not confirm revocation. Reload before retrying.");
    } finally {
      setBusy(false);
    }
  }
  async function next() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const p = await post("ListPortalGrants", { contactId, offset: items.length }, page, onDenied);
      setItems((old) => [...old, ...p.items]);
      setMore(p.hasMore);
    } catch {
      setError("Could not load more grants.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Contact portal grants">
      <h3>Portal access</h3>
      {error && <p role="alert">{error}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.principalId} · {item.state}
            {canWrite && item.state === "active" && (
              <button type="button" disabled={busy} onClick={() => void revoke(item.id)}>
                Revoke grant
              </button>
            )}
          </li>
        ))}
      </ul>
      {more && (
        <button type="button" disabled={busy} onClick={() => void next()}>
          More grants
        </button>
      )}
      {canWrite && (
        <form onSubmit={(e) => void create(e)}>
          <fieldset disabled={busy}>
            <legend>Grant portal access</legend>
            <label>
              Host principal reference
              <input required value={principal} onChange={(e) => setPrincipal(e.target.value)} />
            </label>
            <button type="submit">Create grant</button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
