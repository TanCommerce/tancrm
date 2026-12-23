import { useEffect, useState } from "react";
import { z } from "zod";
import { post, RequestError, statusSettings } from "./api.ts";

const fields = [
  "name",
  "email",
  "status",
  "tag",
  "created",
  "lastContact",
  "storeCustomer",
  "storeOrderCount",
] as const;
type Field = (typeof fields)[number];
const condition = z.object({
  field: z.enum(fields),
  operator: z.string(),
  value: z.string().optional(),
  end: z.string().optional(),
  connectionId: z.string().optional(),
});
type Condition = z.infer<typeof condition>;
const definition = z.object({ mode: z.enum(["all", "any"]), conditions: z.array(condition) });
const segment = z.object({
  id: z.uuid(),
  name: z.string(),
  definition,
  revision: z.int().positive(),
});
type Segment = z.infer<typeof segment>;
const tag = z.object({
  id: z.uuid(),
  label: z.string(),
  state: z.enum(["active", "archived"]),
  revision: z.int().positive(),
});
const preview = z.object({
  items: z.array(
    z.object({ id: z.uuid(), name: z.string(), email: z.string(), status: z.string() }),
  ),
  hasMore: z.boolean(),
  total: z.int().nonnegative(),
  evaluatedAt: z.iso.datetime().optional(),
  segmentRevision: z.int().positive().optional(),
});
const operators: Record<Field, Array<string>> = {
  name: ["equal", "notEqual", "contains"],
  email: ["equal", "notEqual", "contains"],
  status: ["equal", "notEqual"],
  tag: ["has", "lacks"],
  created: ["before", "after", "onOrBefore", "onOrAfter", "range", "missing", "present"],
  storeCustomer: ["isTrue", "isFalse"],
  storeOrderCount: ["equal", "notEqual", "greater", "less", "greaterEqual", "lessEqual", "range"],
  lastContact: ["before", "after", "onOrBefore", "onOrAfter", "range", "missing", "present"],
};
const labels: Record<string, string> = {
  storeCustomer: "Store customer",
  storeOrderCount: "Store order count",
  isTrue: "Is a customer",
  isFalse: "Is not a customer",
  greater: "Greater than",
  less: "Less than",
  greaterEqual: "At least",
  lessEqual: "At most",
  name: "Name",
  email: "Email",
  status: "Status",
  tag: "Tag",
  created: "Created",
  lastContact: "Last contact",
  equal: "Equals",
  notEqual: "Does not equal",
  contains: "Contains",
  has: "Has tag",
  lacks: "Lacks tag",
  before: "Before",
  after: "After",
  onOrBefore: "On or before",
  onOrAfter: "On or after",
  range: "Range",
  missing: "Missing",
  present: "Present",
};
const initial = (): z.infer<typeof definition> => ({
  mode: "all",
  conditions: [{ field: "status", operator: "equal", value: "lead" }],
});
function clean(c: Condition) {
  return {
    field: c.field,
    operator: c.operator,
    ...(!["missing", "present", "isTrue", "isFalse"].includes(c.operator)
      ? { value: c.value ?? "" }
      : null),
    ...(c.operator === "range" ? { end: c.end ?? "" } : null),
    ...(c.field === "storeCustomer" || c.field === "storeOrderCount"
      ? { connectionId: c.connectionId ?? "" }
      : null),
  };
}

export function ContactSegments({
  onClose,
  onDenied,
  canWrite,
}: {
  onClose: () => void;
  onDenied: () => void;
  canWrite: boolean;
}) {
  const [segments, setSegments] = useState<Array<Segment>>([]);
  const [tags, setTags] = useState<Array<z.infer<typeof tag>>>([]);
  const [statuses, setStatuses] = useState<z.infer<typeof statusSettings>["statuses"]>([]);
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState<Segment>();
  const [name, setName] = useState("");
  const [result, setResult] = useState<z.infer<typeof preview>>();
  const [resultOffset, setResultOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    Promise.all([
      post("ListSegments", {}, z.array(segment), onDenied),
      post("ListTags", {}, z.array(tag), onDenied),
      post("GetStatusSettings", {}, statusSettings, onDenied),
    ])
      .then(([saved, vocabulary, settings]) => {
        if (!active) {
          return;
        }
        setSegments(saved);
        setTags(vocabulary.filter((t) => t.state === "active"));
        setStatuses(settings.statuses);
      })
      .catch(() => {
        if (active) {
          setError("Could not load segment settings.");
        }
      });
    return () => {
      active = false;
    };
  }, [attempt, onDenied]);
  function changeCondition(i: number, next: Condition) {
    setDraft((d) => ({ ...d, conditions: d.conditions.map((c, n) => (n === i ? next : c)) }));
    setResult(undefined);
  }
  function choose(s?: Segment) {
    setSelected(s);
    setName(s?.name ?? "");
    setDraft(s?.definition ?? initial());
    setResult(undefined);
    setError("");
  }
  async function runPreview(offset = 0, savedId?: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const next = savedId
        ? await post("PreviewSavedSegment", { id: savedId, offset, limit: 25 }, preview, onDenied)
        : await post(
            "PreviewSegment",
            {
              definition: { ...draft, conditions: draft.conditions.map(clean) },
              offset,
              limit: 25,
            },
            preview,
            onDenied,
          );
      setResult(next);
      setResultOffset(offset);
    } catch (error_) {
      if (!(error_ instanceof RequestError && (error_.status === 401 || error_.status === 403))) {
        setError("Preview failed. Check the conditions and available tags.");
      }
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (busy || !name.trim()) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await post(
        "SaveSegment",
        {
          name: name.trim(),
          mode: draft.mode,
          conditions: draft.conditions.map(clean),
          revision: selected?.revision ?? 0,
          ...(selected ? { id: selected.id } : null),
        },
        segment,
        onDenied,
      );
      setSegments((all) =>
        [...all.filter((s) => s.id !== next.id), next].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setSelected(next);
      setError("Segment saved.");
    } catch (error_) {
      if (!(error_ instanceof RequestError && (error_.status === 401 || error_.status === 403))) {
        setError("Save failed or is uncertain. Reload saved segments before trying again.");
      }
    } finally {
      setBusy(false);
    }
  }
  function defaultValue(field: Field) {
    return field === "tag"
      ? (tags[0]?.id ?? "")
      : field === "status"
        ? (statuses[0]?.key ?? "")
        : "";
  }
  return (
    <section aria-label="Contact segments">
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
      <h2>Contact segments</h2>
      <label>
        Saved segment
        <select
          value={selected?.id ?? ""}
          disabled={busy}
          onChange={(e) => choose(segments.find((s) => s.id === e.target.value))}
        >
          <option value="">New segment</option>
          {segments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {canWrite && (
        <label>
          Segment name{" "}
          <input
            value={name}
            maxLength={120}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <label>
        Match
        <select
          value={draft.mode}
          disabled={busy}
          onChange={(e) => {
            setDraft({ ...draft, mode: e.target.value as "all" | "any" });
            setResult(undefined);
          }}
        >
          <option value="all">All conditions</option>
          <option value="any">Any condition</option>
        </select>
      </label>
      {draft.conditions.map((c, i) => (
        <fieldset key={i} disabled={busy}>
          <legend>Condition {i + 1}</legend>
          <label>
            Field
            <select
              value={c.field}
              onChange={(e) => {
                const field = e.target.value as Field;
                changeCondition(i, {
                  field,
                  operator: operators[field][0],
                  value: field === "storeOrderCount" ? "0" : defaultValue(field),
                  ...(field === "storeCustomer" || field === "storeOrderCount"
                    ? { connectionId: "" }
                    : null),
                });
              }}
            >
              {fields.map((f) => (
                <option key={f} value={f}>
                  {labels[f]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Operator
            <select
              value={c.operator}
              onChange={(e) => changeCondition(i, { ...c, operator: e.target.value })}
            >
              {operators[c.field].map((op) => (
                <option key={op} value={op}>
                  {labels[op]}
                </option>
              ))}
            </select>
          </label>
          {(c.field === "storeCustomer" || c.field === "storeOrderCount") && (
            <label>
              Store connection ID
              <input
                value={c.connectionId ?? ""}
                onChange={(e) => changeCondition(i, { ...c, connectionId: e.target.value })}
              />
            </label>
          )}
          {!["missing", "present", "isTrue", "isFalse"].includes(c.operator) && (
            <label>
              Value
              {c.field === "tag" || c.field === "status" ? (
                <select
                  value={c.value ?? ""}
                  onChange={(e) => changeCondition(i, { ...c, value: e.target.value })}
                >
                  <option value="">Choose a value</option>
                  {c.field === "tag"
                    ? tags.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))
                    : statuses.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                </select>
              ) : (
                <input
                  value={c.value ?? ""}
                  placeholder={
                    c.field === "created" || c.field === "lastContact"
                      ? "2026-01-01T00:00:00Z"
                      : undefined
                  }
                  onChange={(e) => changeCondition(i, { ...c, value: e.target.value })}
                />
              )}
            </label>
          )}
          {c.operator === "range" && (
            <label>
              {c.field === "storeOrderCount" ? "Maximum count" : "End instant"}
              <input
                value={c.end ?? ""}
                placeholder={c.field === "storeOrderCount" ? "10" : "2026-01-02T00:00:00Z"}
                onChange={(e) => changeCondition(i, { ...c, end: e.target.value })}
              />
            </label>
          )}
          {draft.conditions.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setDraft({ ...draft, conditions: draft.conditions.filter((_, n) => n !== i) });
                setResult(undefined);
              }}
            >
              Remove condition
            </button>
          )}
        </fieldset>
      ))}
      <button
        type="button"
        disabled={busy || draft.conditions.length >= 20}
        onClick={() => {
          setDraft({
            ...draft,
            conditions: [...draft.conditions, { field: "name", operator: "contains", value: "" }],
          });
          setResult(undefined);
        }}
      >
        Add condition
      </button>
      <button type="button" disabled={busy} onClick={() => void runPreview()}>
        Preview segment
      </button>
      {selected && (
        <button type="button" disabled={busy} onClick={() => void runPreview(0, selected.id)}>
          Preview saved segment
        </button>
      )}
      {canWrite && (
        <button type="button" disabled={busy || !name.trim()} onClick={() => void save()}>
          Save segment
        </button>
      )}
      {error && (
        <p role="status">
          {error}{" "}
          <button
            type="button"
            onClick={() => {
              choose();
              setAttempt((n) => n + 1);
            }}
          >
            Reload segments
          </button>
        </p>
      )}
      {result && (
        <section aria-label="Segment preview">
          <p>{result.total} matching contacts</p>
          {result.evaluatedAt && (
            <p>
              Saved revision {result.segmentRevision} evaluated at{" "}
              {new Date(result.evaluatedAt).toLocaleString()}
            </p>
          )}
          <ul>
            {result.items.map((c) => (
              <li key={c.id}>
                {c.name} · {c.email} · {c.status}
              </li>
            ))}
          </ul>
          {resultOffset > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runPreview(
                  Math.max(0, resultOffset - 25),
                  result.evaluatedAt ? selected?.id : undefined,
                )
              }
            >
              Previous results
            </button>
          )}
          {result.hasMore && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runPreview(resultOffset + 25, result.evaluatedAt ? selected?.id : undefined)
              }
            >
              Next results
            </button>
          )}
        </section>
      )}
    </section>
  );
}
