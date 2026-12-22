import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const discount = z.discriminatedUnion("type", [
  z.object({ type: z.literal("fixed"), minor: z.int().nonnegative() }),
  z.object({ type: z.literal("percent"), bps: z.int().min(0).max(10000) }),
]);
const pricing = z.object({
  currency: z.string(),
  lines: z.array(
    z.object({
      label: z.string(),
      kind: z.enum(["item", "fee"]),
      quantity: z.string(),
      unitMinor: z.int().nonnegative(),
      taxBps: z.int().min(0).max(10000),
      discount: discount.optional(),
    }),
  ),
  discount: discount.optional(),
  shipping: z
    .object({ minor: z.int().nonnegative(), taxBps: z.int().min(0).max(10000) })
    .optional(),
});
const total = z.object({
  currency: z.string(),
  subtotalMinor: z.int().nonnegative(),
  lineDiscountMinor: z.int().nonnegative(),
  invoiceDiscountMinor: z.int().nonnegative(),
  taxMinor: z.int().nonnegative(),
  shippingMinor: z.int().nonnegative(),
  shippingTaxMinor: z.int().nonnegative(),
  totalMinor: z.int().nonnegative(),
});
const proposal = z.object({
  id: z.uuid(),
  revision: z.int().positive(),
  contactId: z.uuid(),
  state: z.enum(["draft", "issued", "accepted"]),
  number: z.string().optional(),
  title: z.string(),
  content: z.string(),
  pricing,
  total,
  template: z.object({ id: z.uuid(), revision: z.int().positive() }).optional(),
});
const templates = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      revision: z.int().positive(),
      template: z.object({
        title: z.string(),
        content: z.string(),
        state: z.enum(["active", "archived"]),
      }),
    }),
  ),
});
const page = z.object({ items: z.array(proposal), hasMore: z.boolean() });
type Proposal = z.infer<typeof proposal>;
type Pricing = z.infer<typeof pricing>;
const initialPricing = (): Pricing => ({
  currency: "USD",
  lines: [{ label: "", kind: "item", quantity: "1", unitMinor: 0, taxBps: 0 }],
});

type Discount = z.infer<typeof discount>;
function DiscountControl({
  value,
  onChange,
  label,
}: {
  value?: Discount;
  onChange: (value?: Discount) => void;
  label: string;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <label>
        Discount type
        <select
          value={value?.type ?? "none"}
          onChange={(event) => {
            const type = event.target.value;
            onChange(
              type === "fixed"
                ? { type, minor: 0 }
                : type === "percent"
                  ? { type, bps: 0 }
                  : undefined,
            );
          }}
        >
          <option value="none">None</option>
          <option value="fixed">Fixed</option>
          <option value="percent">Percentage</option>
        </select>
      </label>
      {value && (
        <label>
          {value.type === "fixed" ? "Discount in minor units" : "Discount basis points"}
          <input
            type="number"
            min="0"
            max={value.type === "percent" ? 10000 : undefined}
            step="1"
            value={value.type === "fixed" ? value.minor : value.bps}
            onChange={(event) =>
              onChange(
                value.type === "fixed"
                  ? { type: "fixed", minor: Number(event.target.value) }
                  : { type: "percent", bps: Number(event.target.value) },
              )
            }
          />
        </label>
      )}
    </fieldset>
  );
}

export function ProposalDrafts({
  contactId,
  canWrite,
  canIssue,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  canIssue: boolean;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Proposal[]>([]);
  const [available, setAvailable] = useState<z.infer<typeof templates>["items"]>([]);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Proposal>();
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [prices, setPrices] = useState<Pricing>(initialPricing);
  const [preview, setPreview] = useState<z.infer<typeof total>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const key = useRef(crypto.randomUUID());

  useEffect(() => {
    let active = true;
    setItems([]);
    setError("");
    Promise.all([
      post("ListProposalDrafts", { contactId, limit: 25 }, page, onDenied),
      post("ListProposalTemplates", {}, templates, onDenied),
    ])
      .then(([drafts, choices]) => {
        if (active) {
          setItems(drafts.items);
          setMore(drafts.hasMore);
          setAvailable(choices.items.filter((t) => t.template.state === "active"));
        }
      })
      .catch(() => {
        if (active) setError("Could not load proposals.");
      });
    return () => {
      active = false;
    };
  }, [contactId, onDenied, reload]);

  function edit(item?: Proposal) {
    setSelected(item);
    setTitle(item?.title ?? "");
    setContent(item?.content ?? "");
    setPrices(item?.pricing ?? initialPricing());
    setTemplateId("");
    setPreview(undefined);
    setError("");
    setEditing(true);
    key.current = crypto.randomUUID();
  }
  function line(index: number, patch: Partial<Pricing["lines"][number]>) {
    setPrices((prior) => ({
      ...prior,
      lines: prior.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)),
    }));
    setPreview(undefined);
  }
  function changePrices(next: Pricing) {
    setPrices(next);
    setPreview(undefined);
  }
  async function showPreview() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setPreview(await post("PreviewProposalPricing", prices, total, onDenied));
    } catch {
      setPreview(undefined);
      setError("Check the quantities, amounts, currency and rates.");
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || busy) return;
    setBusy(true);
    setError("");
    const chosen = available.find((t) => t.id === templateId);
    try {
      const saved = await post(
        "SaveProposalDraft",
        {
          ...(selected
            ? { id: selected.id, revision: selected.revision }
            : {
                key: key.current,
                contactId,
                ...(chosen ? { template: { id: chosen.id, revision: chosen.revision } } : {}),
              }),
          title,
          content,
          pricing: prices,
        },
        proposal,
        onDenied,
      );
      setItems((prior) => [...prior.filter((p) => p.id !== saved.id), saved]);
      setEditing(false);
      setSelected(undefined);
    } catch (cause) {
      setError(
        cause instanceof RequestError && cause.status === 409
          ? "The proposal or template changed. Reload before editing."
          : "Could not confirm the save. Retry the same draft or reload.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function issue(item: Proposal) {
    if (!canWrite || !canIssue || busy) return;
    setBusy(true);
    setError("");
    try {
      const issued = await post(
        "IssueProposal",
        { id: item.id, revision: item.revision },
        proposal,
        onDenied,
      );
      setItems((prior) => prior.map((p) => (p.id === issued.id ? issued : p)));
    } catch {
      setError("Could not confirm issuance. Retry or reload the proposal.");
    } finally {
      setBusy(false);
    }
  }
  async function nextPage() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await post(
        "ListProposalDrafts",
        { contactId, offset: items.length, limit: 25 },
        page,
        onDenied,
      );
      setItems((prior) => [
        ...prior,
        ...next.items.filter((p) => !prior.some((x) => x.id === p.id)),
      ]);
      setMore(next.hasMore);
    } catch {
      setError("Could not load more proposals.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Contact proposals">
      <h3>Proposals</h3>
      {!editing && (
        <>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                {item.title} · {item.state}
                {item.number ? " · " + item.number : ""} · {item.total.currency}{" "}
                {item.total.totalMinor} minor units
                <details>
                  <summary>View proposal</summary>
                  <p>{item.content}</p>
                  <ul>
                    {item.pricing.lines.map((line, index) => (
                      <li key={index}>
                        {line.label} · {line.quantity} × {line.unitMinor} minor units
                      </li>
                    ))}
                  </ul>
                </details>
                {canWrite && item.state === "draft" && (
                  <button type="button" onClick={() => edit(item)}>
                    Edit proposal
                  </button>
                )}
                {canWrite && canIssue && item.state === "draft" && (
                  <button type="button" disabled={busy} onClick={() => void issue(item)}>
                    Issue and queue email
                  </button>
                )}
              </li>
            ))}
          </ul>
          {more && (
            <button type="button" disabled={busy} onClick={() => void nextPage()}>
              More proposals
            </button>
          )}
          {canWrite && (
            <button type="button" onClick={() => edit()}>
              New proposal
            </button>
          )}
        </>
      )}
      {editing && (
        <form onSubmit={(event) => void save(event)}>
          <fieldset disabled={busy}>
            <legend>{selected ? "Edit proposal" : "New proposal"}</legend>
            {!selected && (
              <label>
                Proposal template
                <select
                  value={templateId}
                  onChange={(event) => {
                    const id = event.target.value;
                    const choice = available.find((t) => t.id === id);
                    setTemplateId(id);
                    if (choice) {
                      setTitle(choice.template.title);
                      setContent(choice.template.content);
                    }
                  }}
                >
                  <option value="">No template</option>
                  {available.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.template.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Proposal title
              <input
                value={title}
                required
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              Proposal scope
              <textarea
                value={content}
                required
                maxLength={12000}
                onChange={(e) => setContent(e.target.value)}
              />
            </label>
            <label>
              Currency
              <input
                value={prices.currency}
                maxLength={3}
                onChange={(e) =>
                  changePrices({ ...prices, currency: e.target.value.toUpperCase() })
                }
              />
            </label>
            {prices.lines.map((l, i) => (
              <fieldset key={i}>
                <legend>Line {i + 1}</legend>
                <label>
                  Label
                  <input
                    value={l.label}
                    required
                    onChange={(e) => line(i, { label: e.target.value })}
                  />
                </label>
                <label>
                  Kind
                  <select
                    value={l.kind}
                    onChange={(e) => line(i, { kind: e.target.value as "item" | "fee" })}
                  >
                    <option value="item">Item</option>
                    <option value="fee">Fee</option>
                  </select>
                </label>
                <label>
                  Quantity
                  <input
                    value={l.quantity}
                    onChange={(e) => line(i, { quantity: e.target.value })}
                  />
                </label>
                <label>
                  Unit price in minor units
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={l.unitMinor}
                    onChange={(e) => line(i, { unitMinor: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Tax basis points
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    step="1"
                    value={l.taxBps}
                    onChange={(e) => line(i, { taxBps: Number(e.target.value) })}
                  />
                </label>
                <DiscountControl
                  label="Line discount"
                  value={l.discount}
                  onChange={(value) => line(i, { discount: value })}
                />
                {prices.lines.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      changePrices({ ...prices, lines: prices.lines.filter((_, n) => n !== i) })
                    }
                  >
                    Remove line
                  </button>
                )}
              </fieldset>
            ))}
            <button
              type="button"
              disabled={prices.lines.length >= 200}
              onClick={() =>
                changePrices({
                  ...prices,
                  lines: [
                    ...prices.lines,
                    { label: "", kind: "item", quantity: "1", unitMinor: 0, taxBps: 0 },
                  ],
                })
              }
            >
              Add line
            </button>
            <DiscountControl
              label="Proposal discount"
              value={prices.discount}
              onChange={(value) => changePrices({ ...prices, discount: value })}
            />
            <label>
              Include shipping
              <input
                type="checkbox"
                checked={Boolean(prices.shipping)}
                onChange={(e) =>
                  changePrices({
                    ...prices,
                    shipping: e.target.checked ? { minor: 0, taxBps: 0 } : undefined,
                  })
                }
              />
            </label>
            {prices.shipping && (
              <>
                <label>
                  Shipping in minor units
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={prices.shipping.minor}
                    onChange={(e) =>
                      changePrices({
                        ...prices,
                        shipping: { ...prices.shipping!, minor: Number(e.target.value) },
                      })
                    }
                  />
                </label>
                <label>
                  Shipping tax basis points
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    step="1"
                    value={prices.shipping.taxBps}
                    onChange={(e) =>
                      changePrices({
                        ...prices,
                        shipping: { ...prices.shipping!, taxBps: Number(e.target.value) },
                      })
                    }
                  />
                </label>
              </>
            )}
            <button type="button" onClick={() => void showPreview()}>
              Preview total
            </button>
            <button type="submit">Save proposal draft</button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError("");
              }}
            >
              Cancel
            </button>
          </fieldset>
          {preview && (
            <section aria-label="Proposal preview">
              <h4>{title || "Proposal"}</h4>
              <p>{content}</p>
              <ul>
                {prices.lines.map((line, index) => (
                  <li key={index}>
                    {line.label} · {line.quantity} × {line.unitMinor} minor units
                  </li>
                ))}
              </ul>
              <p>
                Subtotal {preview.subtotalMinor} · Discounts{" "}
                {preview.lineDiscountMinor + preview.invoiceDiscountMinor} · Tax{" "}
                {preview.taxMinor + preview.shippingTaxMinor} · Shipping {preview.shippingMinor}
              </p>
              <p role="status">
                Total {preview.currency} {preview.totalMinor} minor units
              </p>
            </section>
          )}
        </form>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setReload((n) => n + 1);
            }}
          >
            Reload proposals
          </button>
        </p>
      )}
    </section>
  );
}
