import { useEffect, useState } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const labels = {
  authentication: "CMS authentication",
  site: "CRM site resolution",
  storage: "CRM storage",
  webhooks: "Private webhook configuration",
} as const;
const result = z.object({
  checks: z
    .array(
      z.object({
        id: z.enum(["authentication", "site", "storage", "webhooks"]),
        state: z.enum(["ready", "action-required"]),
        message: z.string(),
      }),
    )
    .length(4),
});

export function EnvironmentChecks({
  onClose,
  onDenied,
}: {
  onClose: () => void;
  onDenied: () => void;
}) {
  const [checks, setChecks] = useState<z.infer<typeof result>["checks"]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const deny = () => {
      if (active) {
        setChecks([]);
        onDenied();
      }
    };
    const clear = () => {
      setChecks([]);
      setState("loading");
    };
    clear();
    window.addEventListener("pagehide", clear);
    void post("CheckEnvironment", {}, result, deny)
      .then((data) => {
        if (active) {
          setChecks(data.checks);
          setState("ready");
        }
      })
      .catch((error: unknown) => {
        if (
          active &&
          !(error instanceof RequestError && (error.status === 401 || error.status === 403))
        ) {
          setState("error");
        }
      });
    return () => {
      active = false;
      window.removeEventListener("pagehide", clear);
    };
  }, [attempt, onDenied]);
  return (
    <div className="tancrm">
      <p>Check the current host configuration. External services are not contacted.</p>
      {state === "loading" ? <p role="status">Checking environment…</p> : null}
      {state === "error" ? <p role="alert">Environment checks are unavailable.</p> : null}
      {state === "ready" ? (
        <ul aria-label="Environment checks">
          {checks.map((check) => (
            <li key={check.id}>
              <strong>{labels[check.id]}</strong> —{" "}
              {check.state === "ready" ? "Ready" : "Action required"}
              {check.state === "action-required" ? <p>{check.message}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" disabled={state === "loading"} onClick={() => setAttempt((n) => n + 1)}>
        Run checks again
      </button>
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
    </div>
  );
}
