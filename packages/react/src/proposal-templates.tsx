import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const template = z.object({
  title: z.string(),
  content: z.string(),
  notes: z.string(),
  currency: z.string(),
  valueMinor: z.int().nonnegative(),
  state: z.enum(["active", "archived"]),
});
const entry = z.object({ id: z.uuid(), revision: z.int().positive(), template });
const page = z.object({ items: z.array(entry) });
type Entry = z.infer<typeof entry>;
const blank = () => ({
  title: "",
  content: "",
  notes: "",
  currency: "USD",
  valueMinor: 0,
  state: "active" as const,
});

export function ProposalTemplates({
  canWrite,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<Entry>>([]);
  const [selected, setSelected] = useState<Entry>();
  const [draft, setDraft] = useState<z.infer<typeof template>>(blank);
  const [amount, setAmount] = useState("0");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const createKey = useRef<string>(crypto.randomUUID());

  function choose(item?: Entry) {
    setSelected(item);
    setDraft(item?.template ?? blank());
    setAmount(String(item?.template.valueMinor ?? 0));
    setError("");
    setMessage("");
    if (!item) {
      createKey.current = crypto.randomUUID();
    }
  }
  useEffect(() => {
    let active = true;
    post("ListProposalTemplates", {}, page, onDenied)
      .then((result) => {
        if (active) {
          setItems(result.items);
          if (result.items[0]) {
            choose(result.items[0]);
          }
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load proposal templates.");
        }
      });
    return () => {
      active = false;
    };
  }, [reload, onDenied]);

  function accept(saved: Entry) {
    setItems((prior) => [...prior.filter((item) => item.id !== saved.id), saved]);
    choose(saved);
    setMessage("Template saved.");
  }
  async function initialize() {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      accept(await post("InitializeProposalTemplate", {}, entry, onDenied));
    } catch {
      setError("Could not initialize the example. Retry safely.");
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !canWrite) {
      return;
    }
    if (!/^\d+$/.test(amount) || !Number.isSafeInteger(Number(amount))) {
      setError("Enter a nonnegative amount in minor units.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    const data = { ...draft, valueMinor: Number(amount) };
    try {
      accept(
        await post(
          "SaveProposalTemplate",
          {
            ...(selected
              ? { id: selected.id, revision: selected.revision }
              : { key: createKey.current, revision: 0 }),
            template: data,
          },
          entry,
          onDenied,
        ),
      );
    } catch (error_) {
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "This template changed. Reload before editing."
          : "The save may be uncertain. Retry the same changes or reload.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Proposal templates">
      <h2>Proposal templates</h2>
      <button type="button" onClick={onClose}>
        Back to contacts
      </button>
      <label>
        Saved template
        <select
          value={selected?.id ?? ""}
          disabled={busy}
          onChange={(e) => choose(items.find((i) => i.id === e.target.value))}
        >
          <option value="">New template</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.template.title}
            </option>
          ))}
        </select>
      </label>
      {canWrite && (
        <button type="button" disabled={busy} onClick={() => void initialize()}>
          Initialize example
        </button>
      )}
      <form onSubmit={(event) => void save(event)}>
        <fieldset disabled={!canWrite || busy}>
          <legend>{selected ? "Revision " + selected.revision : "New proposal template"}</legend>
          <label>
            Template title
            <input
              value={draft.title}
              maxLength={200}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <label>
            Proposal content
            <textarea
              value={draft.content}
              maxLength={12_000}
              onChange={(e) => setDraft({ ...draft, content: e.target.value })}
            />
          </label>
          <label>
            Internal notes
            <textarea
              value={draft.notes}
              maxLength={4000}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            />
          </label>
          <label>
            Currency
            <input
              value={draft.currency}
              maxLength={3}
              onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })}
            />
          </label>
          <label>
            Value in minor units
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label>
            Template state
            <select
              value={draft.state}
              onChange={(e) =>
                setDraft({ ...draft, state: e.target.value as "active" | "archived" })
              }
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          {canWrite && <button type="submit">Save proposal template</button>}
        </fieldset>
      </form>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => setReload((n) => n + 1)}>
            Reload templates
          </button>
        </p>
      )}
    </section>
  );
}
