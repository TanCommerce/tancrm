import { FinancialCustomFields } from "./custom-fields/editor.tsx";
import { downloadPdf } from "./print-document.ts";
import { PricingEditor, pricing, total, initialPricing } from "./pricing-editor.tsx";
import type { Pricing } from "./pricing-editor.tsx";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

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

export function ProposalDrafts({
  contactId,
  canWrite,
  canIssue,
  canPdf,
  canInvoice,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  canIssue: boolean;
  canPdf: boolean;
  canInvoice: boolean;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<Proposal>>([]);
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
  const [invoices, setInvoices] = useState<Record<string, string>>({});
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
        if (active) {
          setError("Could not load proposals.");
        }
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
  function changePrices(next: Pricing) {
    setPrices(next);
    setPreview(undefined);
  }
  async function showPreview() {
    if (busy) {
      return;
    }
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
    if (!canWrite || busy) {
      return;
    }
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
                ...(chosen ? { template: { id: chosen.id, revision: chosen.revision } } : null),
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
    } catch (error_) {
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "The proposal or template changed. Reload before editing."
          : "Could not confirm the save. Retry the same draft or reload.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function pdf(item: Proposal) {
    if (!canPdf || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const file = await post(
        "GetProposalPdf",
        { id: item.id },
        z.object({
          filename: z.string().regex(/^Q-[1-9]\d*\.pdf$/),
          base64: z.string().max(20_000_000),
        }),
        onDenied,
      );
      downloadPdf(file.filename, file.base64);
    } catch {
      setError("Could not generate the proposal PDF. Check the document font configuration.");
    } finally {
      setBusy(false);
    }
  }
  async function issue(item: Proposal) {
    if (!canWrite || !canIssue || busy) {
      return;
    }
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
  async function issueInvoice(item: Proposal) {
    if (!canWrite || !canInvoice || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const invoice = await post(
        "IssueProposalInvoice",
        { id: item.id, revision: item.revision },
        z.object({ id: z.uuid(), number: z.string().regex(/^I-[1-9]\d*$/), proposalId: z.uuid() }),
        onDenied,
      );
      if (invoice.proposalId !== item.id) {
        throw new Error("Invoice link does not match.");
      }
      setInvoices((prior) => ({ ...prior, [item.id]: invoice.number }));
    } catch {
      setError("Could not confirm the linked invoice. Retry or reload the proposal.");
    } finally {
      setBusy(false);
    }
  }
  async function nextPage() {
    if (busy) {
      return;
    }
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
                <FinancialCustomFields
                  ownerType="quote"
                  ownerId={item.id}
                  canWrite={canWrite}
                  onDenied={onDenied}
                />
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
                {canPdf && item.state !== "draft" && (
                  <button type="button" disabled={busy} onClick={() => void pdf(item)}>
                    Download proposal PDF
                  </button>
                )}
                {invoices[item.id] ? (
                  <span role="status"> · Invoice {invoices[item.id]} issued</span>
                ) : canWrite && canInvoice && item.state === "accepted" ? (
                  <button type="button" disabled={busy} onClick={() => void issueInvoice(item)}>
                    Issue linked invoice
                  </button>
                ) : null}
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
                maxLength={12_000}
                onChange={(e) => setContent(e.target.value)}
              />
            </label>
            <PricingEditor
              prices={prices}
              onChange={changePrices}
              discountLabel="Proposal discount"
            />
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
