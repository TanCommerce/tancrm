import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, results } from "./api.ts";

const source = z.object({ id: z.uuid(), name: z.string(), state: z.enum(["active", "revoked"]) });
const sources = z.array(source);
const pending = z.array(z.object({ id: z.uuid(), key: z.string() }));
const batch = z.object({
  items: z.array(z.object({ row: z.int(), state: z.enum(["linked", "pending", "invalid"]) })),
  nextOffset: z.int().nullable(),
});
const rollback = z.object({ revokedLinks: z.int(), retainedCreatedContacts: z.int() });
const rowResult = z.object({ id: z.uuid(), state: z.literal("linked") });

export function CsvImport({
  csv,
  mapping,
  onDenied,
}: {
  csv: string;
  mapping: Record<string, string | undefined>;
  onDenied: () => void;
}) {
  const [all, setAll] = useState<z.infer<typeof sources>>([]);
  const [sourceId, setSourceId] = useState("");
  const [name, setName] = useState("");
  const [evidence, setEvidence] = useState("");
  const [attest, setAttest] = useState(false);
  const [keyHeader, setKeyHeader] = useState("id");
  const [subjectHeader, setSubjectHeader] = useState("");
  const [additionalHeaders, setAdditionalHeaders] = useState(["", "", "", ""]);
  const [waiting, setWaiting] = useState<z.infer<typeof pending>>([]);
  const [rowId, setRowId] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<z.infer<typeof results>["items"]>([]);
  const [contactId, setContactId] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [rollbackConfirm, setRollbackConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = all.find((s) => s.id === sourceId)?.state === "active";
  useEffect(() => {
    let current = true;
    void post("ListCsvSources", {}, sources, onDenied)
      .then((v) => {
        if (current) {
          setAll(v);
        }
      })
      .catch(() => {
        if (current) {
          setMessage("Could not load CSV sources.");
        }
      });
    return () => {
      current = false;
    };
  }, [onDenied]);
  useEffect(() => {
    let current = true;
    setWaiting([]);
    setRowId("");
    setContactId("");
    setConfirm(false);
    setRollbackConfirm(false);
    if (sourceId) {
      void post("ListCsvRows", { sourceId }, pending, onDenied)
        .then((v) => {
          if (current) {
            setWaiting(v);
          }
        })
        .catch(() => {
          if (current) {
            setMessage("Could not load pending rows.");
          }
        });
    }
    return () => {
      current = false;
    };
  }, [sourceId, onDenied]);
  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy || !attest) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const created = await post(
        "CreateCsvSource",
        { name, evidence, attest: true },
        source,
        onDenied,
      );
      setAll((a) => [...a, created]);
      setSourceId(created.id);
      setName("");
      setEvidence("");
      setAttest(false);
      setMessage("Source registered.");
    } catch {
      setMessage("Could not register the source. Check the evidence reference.");
    } finally {
      setBusy(false);
    }
  }
  async function run(e: FormEvent) {
    e.preventDefault();
    if (busy || !active) {
      return;
    }
    setBusy(true);
    setMessage("");
    let offset: number | null = 0,
      linked = 0,
      held = 0,
      invalid = 0;
    try {
      const mapped = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v?.trim()));
      do {
        const result: z.infer<typeof batch> = await post(
          "ImportCsvBatch",
          {
            sourceId,
            csv,
            mapping: mapped,
            keyHeader,
            ...(subjectHeader.trim() ? { subjectHeader: subjectHeader.trim() } : null),
            additionalSubjectHeaders: additionalHeaders
              .map((header) => header.trim())
              .filter(Boolean),
            offset,
          },
          batch,
          onDenied,
        );
        for (const item of result.items) {
          if (item.state === "linked") {
            linked++;
          } else if (item.state === "pending") {
            held++;
          } else {
            invalid++;
          }
        }
        offset = result.nextOffset;
      } while (offset !== null);
      setWaiting(await post("ListCsvRows", { sourceId }, pending, onDenied));
      setMessage(linked + " linked, " + held + " pending, " + invalid + " invalid.");
    } catch {
      setMessage("Import stopped. Retry the same CSV to resume safely.");
    } finally {
      setBusy(false);
    }
  }
  async function search(e: FormEvent) {
    e.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setContactId("");
    setConfirm(false);
    try {
      setMatches((await post("SearchContacts", { query, limit: 25 }, results, onDenied)).items);
    } catch {
      setMessage("Contact search failed.");
    } finally {
      setBusy(false);
    }
  }
  async function resolve(e: FormEvent) {
    e.preventDefault();
    if (busy || !active || !rowId || !contactId || !confirm) {
      return;
    }
    setBusy(true);
    try {
      await post(
        "ResolveCsvRow",
        { sourceId, rowId, contactId, attest: true },
        rowResult,
        onDenied,
      );
      setWaiting((v) => v.filter((r) => r.id !== rowId));
      setRowId("");
      setConfirm(false);
      setContactId("");
      setMessage("Reviewed identity linked.");
    } catch {
      setMessage("Could not link this identity. Check the source and contact.");
    } finally {
      setBusy(false);
    }
  }
  async function undo(e: FormEvent) {
    e.preventDefault();
    if (busy || !active || !rollbackConfirm) {
      return;
    }
    setBusy(true);
    try {
      const r = await post("RollbackCsvSource", { sourceId, confirm: true }, rollback, onDenied);
      setAll((a) => a.map((s) => (s.id === sourceId ? { ...s, state: "revoked" } : s)));
      setRollbackConfirm(false);
      setMessage(
        "Source disabled. " +
          r.revokedLinks +
          " links revoked. " +
          r.retainedCreatedContacts +
          " created contacts retained for review.",
      );
    } catch {
      setMessage("Could not disable the source.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="CSV import">
      <h3>CSV import</h3>
      {message && <p role="status">{message}</p>}
      <form onSubmit={(e) => void create(e)}>
        <fieldset disabled={busy}>
          <legend>Register source</legend>
          <label>
            Source name
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Evidence reference
            <input required value={evidence} onChange={(e) => setEvidence(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
            I verified stable source keys
          </label>
          <button type="submit" disabled={!attest}>
            Register source
          </button>
        </fieldset>
      </form>
      <label>
        Import source
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          <option value="">Choose source</option>
          {all.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.state}
            </option>
          ))}
        </select>
      </label>
      <form onSubmit={(e) => void run(e)}>
        <fieldset disabled={busy || !active}>
          <label>
            Source key header
            <input required value={keyHeader} onChange={(e) => setKeyHeader(e.target.value)} />
          </label>
          <label>
            Source identity header (optional)
            <input value={subjectHeader} onChange={(e) => setSubjectHeader(e.target.value)} />
          </label>
          {additionalHeaders.map((header, index) => (
            <label key={index}>
              Additional identity header {index + 1} (optional)
              <input
                value={header}
                onChange={(e) => {
                  const value = e.target.value;
                  setAdditionalHeaders((headers) =>
                    headers.map((h, i) => (i === index ? value : h)),
                  );
                }}
              />
            </label>
          ))}
          <button type="submit" disabled={!csv}>
            Import mapped CSV
          </button>
        </fieldset>
      </form>
      {active && waiting.length > 0 && (
        <form onSubmit={(e) => void resolve(e)}>
          <fieldset disabled={busy}>
            <legend>Review pending identity</legend>
            <label>
              Pending row
              <select
                required
                value={rowId}
                onChange={(e) => {
                  setRowId(e.target.value);
                  setConfirm(false);
                }}
              >
                <option value="">Choose row</option>
                {waiting.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.key}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Contact
              <select
                required
                value={contactId}
                onChange={(e) => {
                  setContactId(e.target.value);
                  setConfirm(false);
                }}
              >
                <option value="">Choose contact</option>
                {matches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
              />
              I verified this source identity belongs to this contact
            </label>
            <button type="submit" disabled={!confirm}>
              Link reviewed identity
            </button>
          </fieldset>
        </form>
      )}
      {active && waiting.length > 0 && (
        <form onSubmit={(e) => void search(e)}>
          <label>
            Search contacts
            <input required value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Find contact
          </button>
        </form>
      )}
      {active && (
        <form onSubmit={(e) => void undo(e)}>
          <fieldset disabled={busy}>
            <legend>Source rollback</legend>
            <label>
              <input
                type="checkbox"
                checked={rollbackConfirm}
                onChange={(e) => setRollbackConfirm(e.target.checked)}
              />
              Confirm source revocation
            </label>
            <button type="submit" disabled={!rollbackConfirm}>
              Disable source and revoke links
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
