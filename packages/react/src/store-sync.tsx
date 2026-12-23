import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post } from "./api.ts";

const connection = z.object({
  id: z.uuid(),
  scanId: z.uuid(),
  name: z.string(),
  state: z.enum(["active", "disconnected"]),
  cursor: z.string().nullable(),
  complete: z.boolean(),
});
const connections = z.array(connection);
const ok = z.object({}).passthrough();
const mappingSchema = z.object({
  revision: z.int().nonnegative(),
  productEnabled: z.boolean(),
  couponEnabled: z.boolean(),
  createInvoice: z.boolean().default(false),
  copyBilling: z.boolean(),
  copyShipping: z.boolean(),
  productTags: z.record(z.string(), z.uuid()),
  couponTags: z.record(z.string(), z.uuid()),
});
const orders = z.array(
  z.object({
    id: z.uuid(),
    orderId: z.string(),
    contactId: z.uuid(),
    lifecycle: z.string(),
    status: z.string(),
    currency: z.string(),
    totalMinor: z.number(),
    refundedMinor: z.number(),
  }),
);
const history = z.array(
  z.object({
    eventId: z.string(),
    version: z.int(),
    lifecycle: z.string(),
    status: z.string(),
    currency: z.string(),
    refundDeltaMinor: z.int().nullable(),
  }),
);
const pending = z.array(
  z.object({ eventId: z.string(), reason: z.string(), payload: z.object({ orderId: z.string() }) }),
);

export function StoreSync({
  canWrite,
  onClose,
  onDenied,
}: {
  canWrite: boolean;
  onClose: () => void;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<z.infer<typeof connections>>([]);
  const [selected, setSelected] = useState("");
  const [orderRows, setOrderRows] = useState<z.infer<typeof orders>>([]);
  const [reviewRows, setReviewRows] = useState<z.infer<typeof pending>>([]);
  const [name, setName] = useState("");
  const [evidence, setEvidence] = useState("");
  const [subject, setSubject] = useState("");
  const [contactId, setContactId] = useState("");
  const [eventId, setEventId] = useState("");
  const [attest, setAttest] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [mapping, setMapping] = useState("");
  const [historyRows, setHistoryRows] = useState<z.infer<typeof history>>([]);
  const [historyOrder, setHistoryOrder] = useState("");
  const current = items.find((c) => c.id === selected);
  async function refresh() {
    const list = await post("ListStoreConnections", {}, connections, onDenied);
    setItems(list);
  }
  useEffect(() => {
    let active = true;
    void post("ListStoreConnections", {}, connections, onDenied)
      .then((list) => {
        if (active) {
          setItems(list);
        }
      })
      .catch(() => {
        if (active) {
          setMessage("Could not load store connections.");
        }
      });
    return () => {
      active = false;
    };
  }, [onDenied]);
  async function action(fn: () => Promise<void>) {
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch {
      setMessage("The store action could not be confirmed. Reload before retrying.");
    } finally {
      setBusy(false);
    }
  }
  async function inspect(id: string) {
    const [a, b] = await Promise.all([
      post("ListStoreOrders", { id }, orders, onDenied),
      post("ListStorePending", { id }, pending, onDenied),
    ]);
    setOrderRows(a);
    setReviewRows(b);
  }
  function create(e: FormEvent) {
    e.preventDefault();
    void action(async () => {
      const created = await post(
        "CreateStoreConnection",
        { name, evidence },
        z.object({ id: z.uuid() }),
        onDenied,
      );
      await refresh();
      setSelected(created.id);
      setMapping("");
      setName("");
      setEvidence("");
      setAttest(false);
      setOrderRows([]);
      setReviewRows([]);
      setMessage("Connection created.");
    });
  }
  function bind(e: FormEvent) {
    e.preventDefault();
    if (!attest || !current) {
      return;
    }
    void action(async () => {
      await post(
        eventId ? "ReviewStoreEvent" : "BindStoreIdentity",
        {
          id: current.id,
          ...(eventId ? { eventId } : { subject }),
          contactId,
          evidence,
          attest: true,
        },
        ok,
        onDenied,
      );
      await inspect(current.id);
      setSubject("");
      setContactId("");
      setEvidence("");
      setEventId("");
      setAttest(false);
      setMessage("Review saved.");
    });
  }
  return (
    <section aria-label="Store synchronization">
      <h2>Store synchronization</h2>
      {message && <p role="status">{message}</p>}
      <label>
        Connection
        <select
          value={selected}
          disabled={busy}
          onChange={(e) => {
            setSelected(e.target.value);
            setMapping("");
            setHistoryRows([]);
            setHistoryOrder("");
            setOrderRows([]);
            setReviewRows([]);
            setEventId("");
            setAttest(false);
          }}
        >
          <option value="">Choose connection</option>
          {items.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.state}
            </option>
          ))}
        </select>
      </label>
      {current && (
        <>
          <p>Connection ID · {current.id}</p>
          <p>
            Scan {current.complete ? "complete" : "in progress"} · {current.cursor ?? "start"}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void action(() => inspect(current.id))}
          >
            View orders and pending events
          </button>
          {canWrite && current.state === "active" && (
            <>
              {current.complete && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      await post(
                        "StartStoreScan",
                        { id: current.id, scanId: current.scanId },
                        ok,
                        onDenied,
                      );
                      await refresh();
                      setMessage("Scan started.");
                    })
                  }
                >
                  Start another scan
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Disconnect this store and retain its history?")) {
                    void action(async () => {
                      await post(
                        "DisconnectStore",
                        { id: current.id, confirm: true },
                        ok,
                        onDenied,
                      );
                      await refresh();
                      setMessage("Store disconnected.");
                    });
                  }
                }}
              >
                Disconnect store
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    const value = await post(
                      "GetStoreMapping",
                      { id: current.id },
                      mappingSchema,
                      onDenied,
                    );
                    setMapping(JSON.stringify(value, null, 2));
                  })
                }
              >
                Edit mappings
              </button>
              {mapping && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void action(async () => {
                      const value = mappingSchema.parse(JSON.parse(mapping));
                      const saved = await post(
                        "SaveStoreMapping",
                        { id: current.id, mapping: value },
                        mappingSchema,
                        onDenied,
                      );
                      setMapping(JSON.stringify(saved, null, 2));
                      setMessage("Mappings saved.");
                    });
                  }}
                >
                  <label>
                    Store mapping settings
                    <textarea
                      required
                      value={mapping}
                      disabled={busy}
                      onChange={(e) => setMapping(e.target.value)}
                    />
                  </label>
                  <button type="submit" disabled={busy}>
                    Save mappings
                  </button>
                </form>
              )}
              <form onSubmit={bind}>
                <fieldset disabled={busy}>
                  <legend>Attest identity or review event</legend>
                  <label>
                    Source subject
                    <input
                      value={subject}
                      required={!eventId}
                      disabled={!!eventId}
                      onChange={(e) => setSubject(e.target.value)}
                    />
                  </label>
                  <label>
                    Pending event
                    <select
                      value={eventId}
                      onChange={(e) => {
                        setEventId(e.target.value);
                        setAttest(false);
                      }}
                    >
                      <option value="">Bind identity</option>
                      {reviewRows.map((r) => (
                        <option key={r.eventId} value={r.eventId}>
                          {r.eventId} · {r.reason}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Contact ID
                    <input
                      required
                      value={contactId}
                      onChange={(e) => setContactId(e.target.value)}
                    />
                  </label>
                  <label>
                    Evidence reference
                    <input
                      required
                      value={evidence}
                      onChange={(e) => setEvidence(e.target.value)}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={attest}
                      onChange={(e) => setAttest(e.target.checked)}
                    />
                    I verified this identity
                  </label>
                  <button type="submit" disabled={!attest}>
                    Save identity review
                  </button>
                </fieldset>
              </form>
            </>
          )}
          <ul aria-label="Store orders">
            {orderRows.map((o) => (
              <li key={o.id}>
                {o.orderId} · {o.status} · {o.lifecycle} · {o.currency} {o.totalMinor} minor units ·
                refunded {o.refundedMinor}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      const rows = await post(
                        "ListStoreHistory",
                        { id: current.id, orderId: o.orderId },
                        history,
                        onDenied,
                      );
                      setHistoryRows(rows);
                      setHistoryOrder(o.orderId);
                    })
                  }
                >
                  Order history
                </button>
              </li>
            ))}
          </ul>
          {historyOrder && (
            <section aria-label="Store order history">
              <h3>History for {historyOrder}</h3>
              <ul>
                {historyRows.map((e) => (
                  <li key={e.eventId}>
                    {e.version} · {e.lifecycle} · {e.status} · refund{" "}
                    {e.refundDeltaMinor === null
                      ? "unknown"
                      : e.currency + " " + e.refundDeltaMinor}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <ul aria-label="Pending store events">
            {reviewRows.map((r) => (
              <li key={r.eventId}>
                {r.eventId} · {r.payload.orderId} · {r.reason}
              </li>
            ))}
          </ul>
        </>
      )}
      {canWrite && (
        <form onSubmit={create}>
          <fieldset disabled={busy}>
            <legend>Register store connection</legend>
            <label>
              Name
              <input required value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Evidence reference
              <input required value={evidence} onChange={(e) => setEvidence(e.target.value)} />
            </label>
            <button type="submit">Create connection</button>
          </fieldset>
        </form>
      )}
      <button type="button" onClick={onClose}>
        Close
      </button>
    </section>
  );
}
