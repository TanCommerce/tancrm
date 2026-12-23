import { useEffect, useState } from "react";
import { defaultStatusSettings, post, RequestError, statusSettings } from "./api.ts";
import type { StatusSettings } from "./api.ts";

export function StatusSettingsEditor({
  onClose,
  onDenied,
}: {
  onClose: () => void;
  onDenied: () => void;
}) {
  const [settings, setSettings] = useState<StatusSettings>();
  const [state, setState] = useState<
    "loading" | "ready" | "saving" | "stale" | "error" | "uncertain"
  >("loading");
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState("");
  const display = settings?.display ?? defaultStatusSettings.display!;
  function setDisplay(next: typeof display) {
    if (settings) {
      setSettings({ ...settings, display: next });
    }
  }
  useEffect(() => {
    let active = true;
    setSettings(undefined);
    setState("loading");
    void post("GetStatusSettings", {}, statusSettings, onDenied)
      .then((value) => {
        if (active) {
          setSettings(value);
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
  function update(key: string, patch: { label?: string; active?: boolean }) {
    if (!settings) {
      return;
    }
    setSettings({
      ...settings,
      statuses: settings.statuses.map((s) => (s.key === key ? { ...s, ...patch } : s)),
    });
  }
  function add() {
    if (!settings) {
      return;
    }
    let n = 1;
    while (settings.statuses.some((s) => s.key === "status_" + n)) {
      n++;
    }
    setSettings({
      ...settings,
      statuses: [...settings.statuses, { key: "status_" + n, label: "", active: true }],
    });
  }
  async function save() {
    if (!settings || state !== "ready") {
      return;
    }
    if (settings.statuses.some((s) => !s.label.trim())) {
      setMessage("Enter a label for every status.");
      return;
    }
    setState("saving");
    setMessage("");
    try {
      const next = await post("UpdateStatusSettings", settings, statusSettings, onDenied);
      setSettings(next);
      setState("ready");
      setMessage("Status settings saved.");
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        setState("stale");
      } else if (error instanceof RequestError && (error.status === 400 || error.status === 422)) {
        setState("ready");
        setMessage("Check that labels are unique and the default is active.");
      } else {
        setState("uncertain");
      }
    }
  }
  return (
    <section aria-label="Contact status settings">
      <h2>Contact status settings</h2>
      {state === "loading" ? <p role="status">Loading statuses…</p> : null}
      {settings && (state === "ready" || state === "saving") ? (
        <>
          {settings.statuses.map((s) => (
            <fieldset key={s.key} disabled={state === "saving"}>
              <legend>{s.key}</legend>
              <label>
                Status label{" "}
                <input
                  value={s.label}
                  maxLength={80}
                  onChange={(e) => update(s.key, { label: e.target.value })}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={s.active}
                  disabled={s.key === settings.defaultStatus}
                  onChange={(e) => update(s.key, { active: e.target.checked })}
                />{" "}
                Active
              </label>
            </fieldset>
          ))}
          <label>
            Default contact status
            <select
              value={settings.defaultStatus}
              disabled={state === "saving"}
              onChange={(e) => setSettings({ ...settings, defaultStatus: e.target.value })}
            >
              {settings.statuses
                .filter((s) => s.active)
                .map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label || s.key}
                  </option>
                ))}
            </select>
          </label>
          <fieldset disabled={state === "saving"}>
            <legend>Default directory display</legend>
            {(["email", "status"] as const).map((column) => (
              <label key={column}>
                <input
                  type="checkbox"
                  checked={display.columns.includes(column)}
                  onChange={(e) =>
                    setDisplay({
                      ...display,
                      columns: e.target.checked
                        ? [...display.columns, column]
                        : display.columns.filter((c) => c !== column),
                    })
                  }
                />{" "}
                Show {column}
              </label>
            ))}
            <ol>
              {display.columns.map((column, i) => (
                <li key={column}>
                  {column}{" "}
                  <button
                    type="button"
                    disabled={i === 0}
                    onClick={() => {
                      const columns = [...display.columns];
                      [columns[i - 1], columns[i]] = [columns[i]!, columns[i - 1]!];
                      setDisplay({ ...display, columns });
                    }}
                  >
                    Move {column} earlier
                  </button>
                </li>
              ))}
            </ol>
            <label>
              Default sort field{" "}
              <select
                value={display.sort.field}
                onChange={(e) =>
                  setDisplay({
                    ...display,
                    sort: { ...display.sort, field: e.target.value as typeof display.sort.field },
                  })
                }
              >
                {(["id", "name", "email", "status"] as const).map((field) => (
                  <option key={field} value={field}>
                    {field}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Default sort direction{" "}
              <select
                value={display.sort.dir}
                onChange={(e) =>
                  setDisplay({
                    ...display,
                    sort: { ...display.sort, dir: e.target.value as "asc" | "desc" },
                  })
                }
              >
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </label>
          </fieldset>
          <button
            type="button"
            disabled={state === "saving" || settings.statuses.length >= 100}
            onClick={add}
          >
            Add status
          </button>
          <button type="button" disabled={state === "saving"} onClick={() => void save()}>
            Save status settings
          </button>
        </>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {state === "stale" || state === "error" || state === "uncertain" ? (
        <>
          <p role="alert">
            {state === "stale"
              ? "Settings changed. Reload before saving."
              : state === "uncertain"
                ? "The save could not be confirmed. Reload the current settings."
                : "Unable to load status settings."}
          </p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            Reload status settings
          </button>
        </>
      ) : null}
      <button type="button" disabled={state === "saving"} onClick={onClose}>
        Back to contacts
      </button>
    </section>
  );
}
