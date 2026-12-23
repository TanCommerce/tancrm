import { PortalPolicySettings } from "./portal-policy.tsx";
import { useEffect, useState } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const controlsSchema = z.object({
  revision: z.int().nonnegative(),
  features: z.array(
    z.object({
      key: z.string(),
      defaultEnabled: z.boolean(),
      available: z.boolean(),
      enabled: z.boolean(),
    }),
  ),
});
type Controls = z.infer<typeof controlsSchema>;

export function FeatureControls({
  onClose,
  onDenied,
}: {
  onClose: () => void;
  onDenied: () => void;
}) {
  const [controls, setControls] = useState<Controls>();
  const [state, setState] = useState<"loading" | "ready" | "error" | "stale" | "uncertain">(
    "loading",
  );
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    setControls(undefined);
    setState("loading");
    void post("GetFeatureControls", {}, controlsSchema, onDenied)
      .then((data) => {
        if (active) {
          setControls(data);
          setState("ready");
        }
      })
      .catch(() => {
        if (active) {
          setState("error");
        }
      });
    return () => {
      active = false;
    };
  }, [attempt, onDenied]);
  async function toggle(key: string, enabled: boolean) {
    if (!controls || state !== "ready" || saving) {
      return;
    }
    setSaving(true);
    try {
      const data = await post(
        "UpdateFeatureControls",
        { key, enabled, revision: controls.revision },
        controlsSchema,
        onDenied,
      );
      setControls(data);
    } catch (error) {
      setControls(undefined);
      setState(error instanceof RequestError && error.status === 409 ? "stale" : "uncertain");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section aria-label="Bundled feature controls">
      <h2>Bundled features</h2>
      <p>Unavailable features require an installed implementation and any host dependencies.</p>
      {state === "ready" && controls?.features.some((f) => f.key === "portal" && f.available) && (
        <PortalPolicySettings onDenied={onDenied} />
      )}
      {state === "loading" ? <p role="status">Loading feature controls…</p> : null}
      {state === "ready" && controls ? (
        <ul>
          {controls.features.map((feature) => (
            <li key={feature.key}>
              {feature.key}{" "}
              {feature.available ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void toggle(feature.key, !feature.enabled)}
                >
                  {feature.enabled ? "Disable" : "Enable"} {feature.key}
                </button>
              ) : (
                <span>Unavailable</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {state === "error" || state === "stale" || state === "uncertain" ? (
        <>
          <p role="alert">
            {state === "stale"
              ? "Settings changed. Reload before saving."
              : state === "uncertain"
                ? "The change could not be confirmed. Reload the current settings."
                : "Unable to load feature controls."}
          </p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Reload feature controls
          </button>
        </>
      ) : null}
      <button type="button" disabled={saving} onClick={onClose}>
        Back to contacts
      </button>
    </section>
  );
}
