import { useEffect, useState } from "react";
import { z } from "zod";
import { post, RequestError } from "../api.ts";

const families = ["contact", "company", "address", "quote", "invoice", "transaction"] as const;
const types = [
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
] as const;
const definition = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(types),
  options: z.array(z.string()).optional(),
  visibility: z.enum(["visible", "hidden"]),
  state: z.enum(["active", "retired"]),
  position: z.int(),
  autoNumber: z.object({ prefix: z.string(), nextNumber: z.int(), suffix: z.string() }).optional(),
});
const settings = z.object({
  objectType: z.enum(families),
  fields: z.array(definition),
  revision: z.int(),
});
type Field = z.infer<typeof definition>;
type Family = (typeof families)[number];

export function CustomFieldSettings() {
  const [family, setFamily] = useState<Family>("contact");
  const [fields, setFields] = useState<Array<Field>>([]);
  const [revision, setRevision] = useState(0);
  const [canWrite, setCanWrite] = useState(false);
  const [companiesDisabled, setCompaniesDisabled] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "denied" | "error" | "saving">(
    "loading",
  );
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    const deny = () => {
      if (active) {
        setFields([]);
        setCanWrite(false);
        setState("denied");
      }
    };
    setFields([]);
    setCanWrite(false);
    setState("loading");
    void Promise.all([
      post("GetCustomFieldSettings", { objectType: family }, settings, deny),
      post(
        "CustomFieldAccess",
        {},
        z.object({ canWrite: z.boolean(), companiesDisabled: z.boolean().optional() }),
        deny,
      ),
    ])
      .then(([data, access]) => {
        if (!active) {
          return;
        }
        setFields(data.fields);
        setRevision(data.revision);
        setCanWrite(access.canWrite);
        setCompaniesDisabled(Boolean(access.companiesDisabled));
        setState("ready");
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
          deny();
        } else {
          setState("error");
        }
      });
    return () => {
      active = false;
    };
  }, [family, reload]);
  function update(i: number, patch: Partial<Field>) {
    setFields((old) => old.map((field, index) => (index === i ? { ...field, ...patch } : field)));
  }
  function add() {
    const position = Array.from({ length: 128 }, (_, i) => i).find(
      (i) => !fields.some((f) => f.state === "active" && f.position === i),
    );
    if (position === undefined) {
      setMessage("All 128 active positions are in use.");
      return;
    }
    let n = 1;
    while (fields.some((f) => f.key === "field" + n)) {
      n++;
    }
    setFields([
      ...fields,
      {
        key: "field" + n,
        label: "",
        type: "text",
        visibility: "visible",
        state: "active",
        position,
      },
    ]);
  }
  async function save() {
    setState("saving");
    setMessage("");
    try {
      const data = await post(
        "UpdateCustomFieldSettings",
        { objectType: family, fields, revision },
        settings,
        () => {
          setFields([]);
          setCanWrite(false);
          setState("denied");
        },
      );
      setFields(data.fields);
      setRevision(data.revision);
      setState("ready");
      setMessage("Settings saved.");
    } catch (error) {
      if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
        return;
      }
      setState("ready");
      setMessage(
        error instanceof RequestError && error.status === 409
          ? "Settings changed. Reload before saving."
          : "Settings could not be saved. Check field keys, labels and options.",
      );
    }
  }
  return (
    <section className="tancrm">
      <h1>CRM custom fields</h1>
      <label>
        Object family{" "}
        <select
          value={family}
          onChange={(e) => {
            setMessage("");
            setFamily(e.target.value as Family);
          }}
        >
          {families
            .filter((f) => f !== "company" || !companiesDisabled)
            .map((f) => (
              <option key={f}>{f}</option>
            ))}
        </select>
      </label>
      {["quote", "invoice", "transaction"].includes(family) && (
        <p>Record values are unavailable until this workflow is implemented.</p>
      )}
      {state === "loading" && <p role="status">Loading settings…</p>}
      {state === "denied" && <p role="alert">CRM access required.</p>}
      {state === "error" && <p role="alert">Could not load settings.</p>}
      {(state === "ready" || state === "saving") && (
        <>
          {fields.map((f, i) => (
            <fieldset key={i} disabled={!canWrite || state === "saving"}>
              <legend>
                {f.label || "New field"} {f.state === "retired" ? "(retired)" : ""}
              </legend>
              <label>
                Field key{" "}
                <input
                  value={f.key}
                  readOnly={revision > 0}
                  onChange={(e) => update(i, { key: e.target.value })}
                />
              </label>
              <label>
                Label{" "}
                <input value={f.label} onChange={(e) => update(i, { label: e.target.value })} />
              </label>
              <label>
                Type{" "}
                <select
                  value={f.type}
                  onChange={(e) => {
                    const type = e.target.value as Field["type"];
                    update(i, {
                      type,
                      options: ["select", "radio", "checkbox"].includes(type)
                        ? (f.options ?? ["Option"])
                        : undefined,
                      autoNumber:
                        type === "autonumber"
                          ? (f.autoNumber ?? { prefix: "", nextNumber: 1, suffix: "" })
                          : undefined,
                    });
                  }}
                >
                  {types.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              {f.options && (
                <label>
                  Options, one per line{" "}
                  <textarea
                    value={f.options.join("\n")}
                    onChange={(e) => update(i, { options: e.target.value.split("\n") })}
                  />
                </label>
              )}
              {f.autoNumber && (
                <>
                  <label>
                    Prefix{" "}
                    <input
                      value={f.autoNumber.prefix}
                      onChange={(e) =>
                        update(i, { autoNumber: { ...f.autoNumber!, prefix: e.target.value } })
                      }
                    />
                  </label>
                  <label>
                    Next number{" "}
                    <input
                      type="number"
                      min="1"
                      value={f.autoNumber.nextNumber}
                      onChange={(e) =>
                        update(i, {
                          autoNumber: { ...f.autoNumber!, nextNumber: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                  <label>
                    Suffix{" "}
                    <input
                      value={f.autoNumber.suffix}
                      onChange={(e) =>
                        update(i, { autoNumber: { ...f.autoNumber!, suffix: e.target.value } })
                      }
                    />
                  </label>
                </>
              )}
              <label>
                Visibility{" "}
                <select
                  value={f.visibility}
                  onChange={(e) => update(i, { visibility: e.target.value as Field["visibility"] })}
                >
                  <option>visible</option>
                  <option>hidden</option>
                </select>
              </label>
              <label>
                Position{" "}
                <input
                  type="number"
                  min="0"
                  max="127"
                  value={f.position}
                  onChange={(e) => update(i, { position: Number(e.target.value) })}
                />
              </label>
              <button
                type="button"
                onClick={() => update(i, { state: f.state === "active" ? "retired" : "active" })}
              >
                {f.state === "active" ? "Retire" : "Restore"}
              </button>
            </fieldset>
          ))}
          {canWrite && (
            <div className="tc-tools">
              <button type="button" disabled={state === "saving"} onClick={add}>
                Add field
              </button>
              <button type="button" disabled={state === "saving"} onClick={() => void save()}>
                Save field settings
              </button>
            </div>
          )}
        </>
      )}
      <button
        type="button"
        onClick={() => {
          setMessage("");
          setReload((n) => n + 1);
        }}
      >
        Reload settings
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
