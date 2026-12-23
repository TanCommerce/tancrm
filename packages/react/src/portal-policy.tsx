import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post } from "./api.ts";

const policy = z.object({
  revision: z.int().nonnegative(),
  allowedStatuses: z.array(z.string()).nullable(),
});
export function PortalPolicySettings({ onDenied }: { onDenied: () => void }) {
  const [current, setCurrent] = useState<z.infer<typeof policy>>();
  const [all, setAll] = useState(true);
  const [statuses, setStatuses] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function apply(value: z.infer<typeof policy>) {
    setCurrent(value);
    setAll(value.allowedStatuses === null);
    setStatuses(value.allowedStatuses?.join(", ") ?? "");
  }
  useEffect(() => {
    let active = true;
    post("GetPortalPolicy", {}, policy, onDenied)
      .then((p) => {
        if (active) {
          apply(p);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load portal policy.");
        }
      });
    return () => {
      active = false;
    };
  }, [onDenied]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!current || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      apply(
        await post(
          "UpdatePortalPolicy",
          {
            revision: current.revision,
            allowedStatuses: all
              ? null
              : statuses
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
          },
          policy,
          onDenied,
        ),
      );
    } catch {
      setCurrent(undefined);
      setError("Could not confirm the policy. Reload before saving.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Portal access policy">
      <h3>Portal access policy</h3>
      <p>Removing access revokes affected grants. Re-enabling access requires a new grant.</p>
      {error && <p role="alert">{error}</p>}
      {current && (
        <form onSubmit={(e) => void save(e)}>
          <fieldset disabled={busy}>
            <label>
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{" "}
              Allow all statuses
            </label>
            {!all && (
              <label>
                Allowed status keys
                <input value={statuses} onChange={(e) => setStatuses(e.target.value)} />
              </label>
            )}
            <button type="submit">Save portal policy</button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
