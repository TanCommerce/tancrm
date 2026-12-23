import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { post, RequestError } from "../api.ts";

const field = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum([
    "text",
    "textarea",
    "date",
    "select",
    "tel",
    "price",
    "numberfloat",
    "numberint",
    "email",
    "radio",
    "checkbox",
    "autonumber",
  ]),
  options: z.array(z.string()).optional(),
  visibility: z.enum(["visible", "hidden"]),
  state: z.enum(["active", "retired"]),
  position: z.int(),
});
const settings = z.object({ fields: z.array(field) });
const value = z.union([z.string(), z.int(), z.array(z.string()), z.null()]);
const values = z.object({
  ownerRevision: z.int().positive(),
  fields: z.array(
    z.object({
      key: z.string(),
      revision: z.int().positive(),
      value,
      addressSlot: z.enum(["primary", "secondary"]).optional(),
    }),
  ),
});
type Field = z.infer<typeof field>;
type Slot = "primary" | "secondary";
type Owner = "contact" | "company" | "quote" | "invoice" | "transaction";
type Change = {
  key: string;
  revision: number;
  addressSlot?: Slot;
  value?: string | number | Array<string> | null;
};
type Entry = {
  field: Field;
  slot?: Slot;
  revision: number;
  raw: string | Array<string>;
  dirty: boolean;
};
const identity = (key: string, slot?: Slot) => (slot ?? "") + ":" + key;

export function useCustomFieldEditor(
  ownerType: Owner,
  ownerId: string | undefined,
  onDenied: () => void,
  secondaryEnabled = true,
  enabled = true,
) {
  const [entries, setEntries] = useState<Array<Entry>>([]);
  const [ownerRevision, setOwnerRevision] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error" | "denied">("loading");
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const entriesRef = useRef<Array<Entry>>([]);
  const readyRef = useRef<Promise<boolean>>(Promise.resolve(false));
  const denyRef = useRef(onDenied);
  useEffect(() => {
    denyRef.current = onDenied;
  }, [onDenied]);
  useEffect(() => {
    let active = true;
    const deny = () => {
      if (!active) {
        return;
      }
      entriesRef.current = [];
      setEntries([]);
      setState("denied");
      denyRef.current();
    };
    setEntries([]);
    setMessage("");
    setState("loading");
    if (!enabled) {
      entriesRef.current = [];
      readyRef.current = Promise.resolve(true);
      setState("ready");
      return () => {
        active = false;
      };
    }
    readyRef.current = Promise.all([
      post("GetCustomFieldSettings", { objectType: ownerType }, settings, deny),
      ownerType === "contact" || ownerType === "company"
        ? post("GetCustomFieldSettings", { objectType: "address" }, settings, deny)
        : Promise.resolve({ fields: [] }),
      ownerId
        ? post("GetCustomFieldValues", { ownerType, ownerId }, values, deny)
        : Promise.resolve({ fields: [] }),
    ])
      .then(([record, address, saved]) => {
        if (!active) {
          return false;
        }
        setOwnerRevision("ownerRevision" in saved ? saved.ownerRevision : 0);
        const rows: Array<Entry> = [];
        function add(fields: Array<Field>, slot?: Slot) {
          for (const f of fields
            .filter((f) => f.state === "active" && f.visibility === "visible")
            .sort((a, b) => a.position - b.position)) {
            const prior = saved.fields.find((v) => v.key === f.key && v.addressSlot === slot);
            const raw = prior?.value;
            rows.push({
              field: f,
              ...(slot ? { slot } : null),
              revision: prior?.revision ?? 0,
              raw: Array.isArray(raw)
                ? raw
                : raw === null || raw === undefined
                  ? f.type === "checkbox"
                    ? []
                    : ""
                  : String(raw),
              dirty: false,
            });
          }
        }
        add(record.fields);
        add(address.fields, "primary");
        if (secondaryEnabled) {
          add(address.fields, "secondary");
        }
        entriesRef.current = rows;
        setEntries(rows);
        setState("ready");
        return true;
      })
      .catch((error: unknown) => {
        if (!active) {
          return false;
        }
        if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
          deny();
        } else if (error instanceof RequestError && error.status === 404 && ownerId) {
          setState("ready");
          setMessage("Custom fields are unavailable for this record.");
          return true;
        } else {
          setState("error");
        }
        return false;
      });
    return () => {
      active = false;
    };
  }, [ownerType, ownerId, secondaryEnabled, enabled, reload]);

  function change(key: string, slot: Slot | undefined, raw: string | Array<string>) {
    const next = entriesRef.current.map((e) =>
      identity(e.field.key, e.slot) === identity(key, slot) ? { ...e, raw, dirty: true } : e,
    );
    entriesRef.current = next;
    setEntries(next);
    setMessage("");
  }
  function changes(): Array<Change> | undefined {
    const result: Array<Change> = [];
    for (const e of entriesRef.current) {
      if (e.field.type === "autonumber") {
        if (!e.revision) {
          result.push({
            key: e.field.key,
            revision: 0,
            ...(e.slot ? { addressSlot: e.slot } : null),
          });
        }
        continue;
      }
      if (!e.dirty) {
        continue;
      }
      let v: Change["value"] = e.raw;
      if (e.raw === "" || (Array.isArray(e.raw) && !e.raw.length)) {
        if (!e.revision) {
          continue;
        }
        v = null;
      } else if (e.field.type === "numberint") {
        const n = Number(e.raw);
        if (typeof e.raw !== "string" || !/^-?\d+$/.test(e.raw) || !Number.isSafeInteger(n)) {
          setMessage("Enter a valid whole number for " + e.field.label + ".");
          return undefined;
        }
        v = n;
      }
      result.push({
        key: e.field.key,
        revision: e.revision,
        ...(e.slot ? { addressSlot: e.slot } : null),
        value: v,
      });
    }
    return result;
  }
  return {
    entries,
    ownerRevision,
    waitReady: () => readyRef.current,
    state,
    message,
    setMessage,
    change,
    changes,
    retry: () => setReload((n) => n + 1),
  };
}
type Editor = ReturnType<typeof useCustomFieldEditor>;

export function CustomFieldControls({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  if (editor.state === "loading") {
    return <p role="status">Loading custom fields…</p>;
  }
  if (editor.state === "error") {
    return (
      <p role="alert">
        Custom fields could not be loaded.{" "}
        <button type="button" onClick={editor.retry}>
          Retry
        </button>
      </p>
    );
  }
  if (editor.state === "denied") {
    return null;
  }
  return (
    <>
      {editor.message ? <p role="alert">{editor.message}</p> : null}
      {editor.entries.map(({ field: f, slot, raw, revision }) => {
        const label = f.label + (slot ? " (" + slot + ")" : "");
        const key = identity(f.key, slot);
        const set = (v: string | Array<string>) => editor.change(f.key, slot, v);
        if (f.type === "autonumber") {
          return (
            <p key={key}>
              {label}: {revision ? String(raw) : "Assigned on save"}
            </p>
          );
        }
        if (f.type === "checkbox" || f.type === "radio") {
          return (
            <fieldset key={key} disabled={disabled}>
              <legend>{label}</legend>
              {f.options?.map((option) => (
                <label key={option}>
                  <input
                    type={f.type === "radio" ? "radio" : "checkbox"}
                    name={key}
                    checked={
                      f.type === "radio"
                        ? raw === option
                        : Array.isArray(raw) && raw.includes(option)
                    }
                    onChange={(e) =>
                      f.type === "radio"
                        ? set(option)
                        : set(
                            e.target.checked
                              ? [...(Array.isArray(raw) ? raw : []), option]
                              : (Array.isArray(raw) ? raw : []).filter((v) => v !== option),
                          )
                    }
                  />
                  {option}
                </label>
              ))}
            </fieldset>
          );
        }
        return (
          <label className="tc-field" key={key}>
            {label}
            {f.type === "textarea" ? (
              <textarea
                disabled={disabled}
                value={String(raw)}
                onChange={(e) => set(e.target.value)}
              />
            ) : f.type === "select" ? (
              <select
                aria-label={label}
                disabled={disabled}
                value={String(raw)}
                onChange={(e) => set(e.target.value)}
              >
                <option value="">Choose an option</option>
                {f.options?.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <input
                disabled={disabled}
                type={f.type === "date" || f.type === "email" || f.type === "tel" ? f.type : "text"}
                inputMode={
                  ["price", "numberfloat", "numberint"].includes(f.type) ? "decimal" : undefined
                }
                value={String(raw)}
                onChange={(e) => set(e.target.value)}
              />
            )}
          </label>
        );
      })}
    </>
  );
}

export function CustomFieldDisplay({
  ownerType,
  ownerId,
  onDenied,
  secondaryEnabled = true,
  enabled = true,
}: {
  ownerType: "contact" | "company";
  ownerId: string;
  onDenied: () => void;
  secondaryEnabled?: boolean;
  enabled?: boolean;
}) {
  const editor = useCustomFieldEditor(ownerType, ownerId, onDenied, secondaryEnabled, enabled);
  if (!enabled) {
    return null;
  }
  if (editor.state === "error") {
    return (
      <p role="alert">
        Custom fields could not be loaded.{" "}
        <button type="button" onClick={editor.retry}>
          Retry
        </button>
      </p>
    );
  }
  const rows = editor.entries.filter(
    (e) => e.revision && (Array.isArray(e.raw) ? e.raw.length > 0 : e.raw !== ""),
  );
  if (!rows.length) {
    return null;
  }
  return (
    <dl className="tc-profile" aria-label="Custom fields">
      {rows.map(({ field, slot, raw }) => (
        <div className="tc-profile-entry" key={identity(field.key, slot)}>
          <dt>
            {field.label}
            {slot ? " (" + slot + ")" : ""}
          </dt>
          <dd>{Array.isArray(raw) ? raw.join(", ") : raw}</dd>
        </div>
      ))}
    </dl>
  );
}

export function FinancialCustomFields({
  ownerType,
  ownerId,
  canWrite,
  onDenied,
}: {
  ownerType: "quote" | "invoice" | "transaction";
  ownerId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Custom fields
      </button>
      {open && <FinancialFieldEditor {...{ ownerType, ownerId, canWrite, onDenied }} />}
    </>
  );
}

function FinancialFieldEditor({
  ownerType,
  ownerId,
  canWrite,
  onDenied,
}: {
  ownerType: "quote" | "invoice" | "transaction";
  ownerId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const editor = useCustomFieldEditor(ownerType, ownerId, onDenied, false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save() {
    const fields = editor.changes();
    if (!fields?.length || !editor.ownerRevision) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await post(
        "UpdateCustomFieldValues",
        { ownerType, ownerId, ownerRevision: editor.ownerRevision, fields },
        values,
        onDenied,
      );
      setMessage("Custom fields saved.");
      editor.retry();
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        setMessage("Fields changed. Reload before editing.");
      } else {
        setMessage("Custom fields could not be saved.");
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Financial custom fields">
      <CustomFieldControls editor={editor} disabled={!canWrite || busy} />
      {canWrite && (
        <button
          type="button"
          disabled={busy || editor.state !== "ready"}
          onClick={() => void save()}
        >
          Save custom fields
        </button>
      )}
      <button type="button" disabled={busy} onClick={editor.retry}>
        Reload custom fields
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
