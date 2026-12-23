import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { CsvImport } from "./csv-import.tsx";
import { post } from "./api.ts";

const fields = [
  "name",
  "email",
  "status",
  "address1",
  "address2",
  "city",
  "county",
  "postcode",
  "country",
  "secondaryAddress1",
  "secondaryAddress2",
  "secondaryCity",
  "secondaryCounty",
  "secondaryPostcode",
  "secondaryCountry",
] as const;
type Field = (typeof fields)[number];
const checked = z.object({
  headers: z.array(z.string()),
  rows: z.array(
    z.object({
      row: z.int().positive(),
      errors: z.array(z.string()),
    }),
  ),
});
const segments = z.array(z.object({ id: z.uuid(), name: z.string() }));
const exported = z.object({ csv: z.string(), count: z.int().nonnegative() });

export function ContactCsv({
  canWrite,
  importAvailable,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  importAvailable?: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [csv, setCsv] = useState("");
  const [mapping, setMapping] = useState<Partial<Record<Field, string>>>({
    name: "name",
    email: "email",
    status: "status",
  });
  const [selected, setSelected] = useState<Array<Field>>(["name", "email", "status"]);
  const [saved, setSaved] = useState<z.infer<typeof segments>>([]);
  const [segment, setSegment] = useState("");
  const [result, setResult] = useState<z.infer<typeof checked>>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void post("ListSegments", {}, segments, onDenied)
      .then((data) => {
        if (current) {
          setSaved(data);
        }
      })
      .catch(() => {
        if (current) {
          setMessage("Saved segments could not be loaded.");
        }
      });
    return () => {
      current = false;
    };
  }, [onDenied]);
  async function validate(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setResult(undefined);
    setMessage("");
    try {
      const mapped = Object.fromEntries(
        Object.entries(mapping).filter(([, header]) => header?.trim()),
      );
      setResult(await post("PreflightCsv", { csv, mapping: mapped }, checked, onDenied));
    } catch {
      setMessage("CSV could not be validated. Check headers and mappings.");
    } finally {
      setBusy(false);
    }
  }
  async function download(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await post(
        "ExportCsv",
        { fields: selected, ...(segment ? { segmentId: segment } : null) },
        exported,
        onDenied,
      );
      const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "tancrm-contacts.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Exported " + result.count + " contacts.");
    } catch {
      setMessage("CSV could not be exported.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Contact CSV">
      <h2>Contact CSV</h2>
      {message && <p role="status">{message}</p>}
      {canWrite && (
        <form onSubmit={(e) => void validate(e)}>
          <fieldset disabled={busy}>
            <legend>Preflight CSV</legend>
            <label>
              CSV text
              <textarea
                required
                value={csv}
                onChange={(e) => {
                  setCsv(e.target.value);
                  setResult(undefined);
                }}
              />
            </label>
            <details>
              <summary>Map CSV headers</summary>
              {fields.map((field) => (
                <label key={field}>
                  {field} header
                  <input
                    value={mapping[field] ?? ""}
                    onChange={(e) => {
                      setMapping((prior) => ({ ...prior, [field]: e.target.value }));
                      setResult(undefined);
                    }}
                  />
                </label>
              ))}
            </details>
            <button type="submit">Validate CSV</button>
          </fieldset>
          {result && (
            <section aria-label="CSV validation">
              <p>{result.rows.length} rows checked.</p>
              <ul>
                {result.rows
                  .filter((r) => r.errors.length)
                  .map((r) => (
                    <li key={r.row}>
                      Row {r.row}: {r.errors.join(" ")}
                    </li>
                  ))}
              </ul>
            </section>
          )}
        </form>
      )}
      <form onSubmit={(e) => void download(e)}>
        <fieldset disabled={busy}>
          <legend>Export contacts</legend>
          <label>
            Segment
            <select value={segment} onChange={(e) => setSegment(e.target.value)}>
              <option value="">All contacts</option>
              {saved.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary>Export fields</summary>
            {fields.map((field) => (
              <label key={field}>
                <input
                  type="checkbox"
                  checked={selected.includes(field)}
                  onChange={(e) =>
                    setSelected((prior) =>
                      e.target.checked ? [...prior, field] : prior.filter((f) => f !== field),
                    )
                  }
                />
                {field}
              </label>
            ))}
          </details>
          <button type="submit" disabled={!selected.length}>
            Download CSV
          </button>
        </fieldset>
      </form>
      {canWrite && importAvailable ? (
        <CsvImport csv={csv} mapping={mapping} onDenied={onDenied} />
      ) : null}
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
    </section>
  );
}
