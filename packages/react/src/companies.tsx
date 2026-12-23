import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { WorkTasks } from "./work-tasks.tsx";
import {
  CustomFieldControls,
  CustomFieldDisplay,
  useCustomFieldEditor,
} from "./custom-fields/editor.tsx";
import {
  access,
  association,
  company,
  companyLinks,
  companyResults,
  contactLinks,
  results,
  post,
  RequestError,
} from "./api.ts";
import type { Company } from "./api.ts";

interface Filter {
  query: string;
  status: string;
  offset: number;
}
const initial: Filter = { query: "", status: "", offset: 0 };
const limit = 25;

const details = [
  ["email", "Business email", 254],
  ["address1", "Address line 1", 200],
  ["address2", "Address line 2", 200],
  ["city", "City", 120],
  ["county", "County", 120],
  ["postcode", "Postcode", 40],
  ["country", "Country", 120],
  ["secondaryAddress1", "Secondary address line 1", 200],
  ["secondaryAddress2", "Secondary address line 2", 200],
  ["secondaryCity", "Secondary city", 120],
  ["secondaryCounty", "Secondary county", 120],
  ["secondaryPostcode", "Secondary postcode", 40],
  ["secondaryCountry", "Secondary country", 120],
  ["mainPhone", "Main phone", 60],
  ["secondaryPhone", "Secondary phone", 60],
  ["twitter", "Twitter identifier", 250],
  ["linkedin", "LinkedIn identifier", 250],
  ["facebook", "Facebook identifier", 250],
] as const;
type DetailKey = (typeof details)[number][0];
type Draft = { name: string; status: string } & Record<DetailKey, string>;
type FormErrors = Partial<Record<"name" | DetailKey, string>>;

function fromCompany(record?: Company): Draft {
  return {
    name: record?.name ?? "",
    status: record?.status ?? "lead",
    ...Object.fromEntries(details.map(([key]) => [key, record?.[key] ?? ""])),
  } as Draft;
}

interface EditorProps {
  company?: Company;
  customFieldsAvailable?: boolean;
  onCancel: () => void;
  onReload: () => void;
  onMissing: () => void;
  onSaved: (record: Company) => void;
  onUncertain: () => void;
  onDenied: () => void;
}

function CompanyEditor({
  company: existing,
  customFieldsAvailable = false,
  onCancel,
  onReload,
  onMissing,
  onSaved,
  onUncertain,
  onDenied,
}: EditorProps) {
  const [draft, setDraft] = useState(() => fromCompany(existing));
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const busy = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const id = useId();
  const custom = useCustomFieldEditor(
    "company",
    existing?.id,
    onDenied,
    true,
    customFieldsAvailable,
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    const name = draft.name.trim();
    const email = draft.email.trim().toLowerCase();
    const nextErrors: FormErrors = {
      name: name ? undefined : "Enter a company name.",
      email:
        !email || z.email().max(254).safeParse(email).success
          ? undefined
          : "Enter a valid business email address.",
    };
    setErrors(nextErrors);
    if (nextErrors.name || nextErrors.email) {
      (nextErrors.name ? nameField : emailField).current?.focus();
      return;
    }

    busy.current = true;
    setSaving(true);
    if (!(await custom.waitReady())) {
      busy.current = false;
      setSaving(false);
      return;
    }
    const customFields = custom.changes();
    if (!customFields) {
      busy.current = false;
      setSaving(false);
      return;
    }
    const profile = Object.fromEntries(
      details.map(([key]) => [key, draft[key].trim() || undefined]),
    );
    try {
      const saved = existing
        ? await post(
            "UpdateCompany",
            {
              ...profile,
              ...(customFields.length ? { customFields } : null),
              name,
              status: draft.status,
              id: existing.id,
              revision: existing.revision,
            },
            company,
            onDenied,
          )
        : await post(
            "CreateCompany",
            {
              ...profile,
              ...(customFields.length ? { customFields } : null),
              name,
              status: draft.status,
            },
            company,
            onDenied,
          );
      onSaved(saved);
    } catch (error) {
      if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
        return;
      }
      if (error instanceof RequestError && error.status === 400) {
        busy.current = false;
        setSaving(false);
        custom.setMessage("Check the custom field values and try again.");
        return;
      }
      if (existing && error instanceof RequestError && error.status === 404) {
        onMissing();
        return;
      }
      if (existing && error instanceof RequestError && error.reason === "STALE_REVISION") {
        setSaving(false);
        setStale(true);
        return;
      }
      onUncertain();
    }
  }

  return (
    <form
      className="tc-editor tc-company-editor"
      autoComplete="off"
      noValidate
      onSubmit={(e) => void submit(e)}
    >
      <label htmlFor={id + "name"}>Company name</label>
      <input
        id={id + "name"}
        autoFocus
        ref={nameField}
        readOnly={saving || stale}
        required
        value={draft.name}
        maxLength={200}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        aria-invalid={!!errors.name}
        aria-describedby={errors.name ? id + "name-error" : undefined}
      />
      {errors.name ? (
        <p id={id + "name-error"} role="alert">
          {errors.name}
        </p>
      ) : null}

      <label htmlFor={id + "status"}>Status</label>
      <select
        id={id + "status"}
        value={draft.status}
        disabled={saving || stale}
        onChange={(event) => setDraft({ ...draft, status: event.target.value })}
      >
        <option value="lead">Lead</option>
        <option value="customer">Customer</option>
      </select>

      {details.map(([key, label, maxLength]) => (
        <div className="tc-field" key={key}>
          <label htmlFor={id + key}>{label}</label>
          <input
            id={id + key}
            ref={key === "email" ? emailField : undefined}
            type={key === "email" ? "email" : "text"}
            readOnly={saving || stale}
            value={draft[key]}
            maxLength={maxLength}
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
            aria-invalid={!!errors[key]}
            aria-describedby={errors[key] ? id + key + "-error" : undefined}
          />
          {errors[key] ? (
            <p id={id + key + "-error"} role="alert">
              {errors[key]}
            </p>
          ) : null}
        </div>
      ))}

      <CustomFieldControls editor={custom} disabled={saving || stale} />
      {stale ? (
        <p role="alert">
          This company changed. Copy any details you want to keep. Reloading will discard your
          draft.
        </p>
      ) : null}
      <div className="tc-actions">
        <button
          className="tc-primary"
          type="submit"
          disabled={saving || stale || custom.state === "error" || custom.state === "denied"}
        >
          {saving ? "Saving…" : "Save company"}
        </button>
        {stale ? (
          <button type="button" onClick={onReload}>
            Reload current company
          </button>
        ) : (
          <button type="button" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

type ListView = {
  kind: "list";
  items: Array<Company>;
  hasMore: boolean;
  canWrite: boolean;
  customFieldsAvailable?: boolean;
  companyBusinessActivityAvailable?: boolean;
  workTasksAvailable?: boolean;
  taskRemindersAvailable?: boolean;
};
type View =
  | ListView
  | {
      kind: "detail";
      company: Company;
      canWrite: boolean;
      customFieldsAvailable?: boolean;
      companyBusinessActivityAvailable?: boolean;
      workTasksAvailable?: boolean;
      taskRemindersAvailable?: boolean;
    }
  | {
      kind: "editor";
      company?: Company;
      customFieldsAvailable?: boolean;
      companyBusinessActivityAvailable?: boolean;
      workTasksAvailable?: boolean;
      taskRemindersAvailable?: boolean;
      request: number;
    }
  | { kind: "start" | "loading" | "opening" | "missing" | "denied" | "uncertain" }
  | { kind: "error"; id?: string };

function StatusLabel({ status }: { status: "lead" | "customer" }) {
  return <span className={"tc-tag tc-" + status}>{status === "lead" ? "Lead" : "Customer"}</span>;
}
function Status({ company: record }: { company: Company }) {
  return <StatusLabel status={record.status} />;
}

export function ContactCompanies({
  contactId,
  canWrite,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [links, setLinks] = useState<z.infer<typeof companyLinks>["items"]>([]);
  const [available, setAvailable] = useState<Array<Company>>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);

  function deny() {
    request.current++;
    setLinks([]);
    setAvailable([]);
    setQuery("");
    setSelected("");
    setLoading(false);
    setBusy(false);
    onDenied();
  }

  async function load(search = query) {
    const current = ++request.current;
    setLoading(true);
    setError("");
    try {
      const [related, companies] = await Promise.all([
        post("ContactCompanies", { contactId, offset: 0, limit: 100 }, companyLinks, deny),
        post(
          "SearchCompanies",
          { query: search.trim() || undefined, limit: 100 },
          companyResults,
          deny,
        ),
      ]);
      if (current !== request.current) {
        return;
      }
      setLinks(related.items);
      setAvailable(companies.items);
      setSelected("");
      setLoading(false);
    } catch (error_) {
      if (current !== request.current) {
        return;
      }
      setLoading(false);
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "Company relationships changed. Reload the list before continuing."
          : "Unable to load company relationships.",
      );
    }
  }

  useEffect(() => {
    void load("");
    const clear = () => {
      request.current++;
      setLinks([]);
      setAvailable([]);
      setQuery("");
      setSelected("");
    };
    window.addEventListener("pagehide", clear);
    return () => {
      // Invalidate every outstanding request, including requests started after this effect.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      request.current++;
      window.removeEventListener("pagehide", clear);
    };
    // The initial load is keyed by the record ID; search changes load explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId]);

  async function link() {
    if (!selected || busy) {
      return;
    }
    setBusy(true);
    try {
      await post("AssociateCompany", { contactId, companyId: selected }, association, deny);
      setBusy(false);
      await load();
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      setBusy(false);
      setError("Unable to link this company. Reload the list and check its current state.");
    }
  }

  async function unlink(linked: z.infer<typeof companyLinks>["items"][number]) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post(
        "UnlinkCompany",
        { id: linked.associationId, revision: linked.associationRevision },
        association,
        deny,
      );
      setBusy(false);
      await load();
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      setBusy(false);
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "This relationship changed. Reload the list before unlinking it."
          : "Unable to unlink this company. Check the list before trying again.",
      );
    }
  }

  const linkedIds = new Set(links.map((item) => item.companyId));
  const choices = available.filter((item) => !linkedIds.has(item.id));
  return (
    <section className="tc-relationships" aria-label="Company relationships">
      <h2>Companies</h2>
      {loading ? <p role="status">Loading company relationships…</p> : null}
      {!loading && links.length ? (
        <ul aria-label="Linked companies">
          {links.map((linked) => (
            <li key={linked.associationId}>
              <span>{linked.name}</span>
              <StatusLabel status={linked.status} />
              {canWrite ? (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={"Unlink " + linked.name}
                  onClick={() => void unlink(linked)}
                >
                  Unlink
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!loading && !links.length ? <p role="status">No companies linked.</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {canWrite ? (
        <form
          className="tc-relationship-picker"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            void link();
          }}
        >
          <label htmlFor="tc-company-choice">Company to link</label>
          <input
            type="search"
            aria-label="Find a company to link"
            value={query}
            maxLength={160}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void load(query);
              }
            }}
          />
          <select
            id="tc-company-choice"
            value={selected}
            disabled={busy || loading || !choices.length}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose a company</option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <button type="submit" disabled={busy || loading || !selected}>
            {busy ? "Saving…" : "Link company"}
          </button>
          {query ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setQuery("");
                void load("");
              }}
            >
              Clear search
            </button>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}

export function CompanyContacts({
  companyId,
  canWrite,
  onDenied,
}: {
  companyId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [links, setLinks] = useState<z.infer<typeof contactLinks>["items"]>([]);
  const [available, setAvailable] = useState<z.infer<typeof results>["items"]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);

  function deny() {
    request.current++;
    setLinks([]);
    setAvailable([]);
    setQuery("");
    setSelected("");
    setLoading(false);
    setBusy(false);
    onDenied();
  }

  async function load(search = query) {
    const current = ++request.current;
    setLoading(true);
    setError("");
    try {
      const [related, contacts] = await Promise.all([
        post("CompanyContacts", { companyId, offset: 0, limit: 100 }, contactLinks, deny),
        post("SearchContacts", { query: search.trim() || undefined, limit: 100 }, results, deny),
      ]);
      if (current !== request.current) {
        return;
      }
      setLinks(related.items);
      setAvailable(contacts.items);
      setSelected("");
      setLoading(false);
    } catch (error_) {
      if (current !== request.current) {
        return;
      }
      setLoading(false);
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "Company relationships changed. Reload the list before continuing."
          : "Unable to load associated people.",
      );
    }
  }

  useEffect(() => {
    void load("");
    const clear = () => {
      request.current++;
      setLinks([]);
      setAvailable([]);
      setQuery("");
      setSelected("");
    };
    window.addEventListener("pagehide", clear);
    return () => {
      // Invalidate every outstanding request, including requests started after this effect.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      request.current++;
      window.removeEventListener("pagehide", clear);
    };
    // The initial load is keyed by the record ID; search changes load explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  async function link() {
    if (!selected || busy) {
      return;
    }
    setBusy(true);
    try {
      await post("AssociateCompany", { companyId, contactId: selected }, association, deny);
      setBusy(false);
      await load();
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      setBusy(false);
      setError("Unable to link this person. Reload the list and check its current state.");
    }
  }

  async function unlink(linked: z.infer<typeof contactLinks>["items"][number]) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post(
        "UnlinkCompany",
        { id: linked.associationId, revision: linked.associationRevision },
        association,
        deny,
      );
      setBusy(false);
      await load();
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      setBusy(false);
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "This relationship changed. Reload the list before unlinking it."
          : "Unable to unlink this person. Check the list before trying again.",
      );
    }
  }

  const linkedIds = new Set(links.map((item) => item.contactId));
  const choices = available.filter((item) => !linkedIds.has(item.id));
  return (
    <section className="tc-relationships" aria-label="Associated people">
      <h2>Associated people</h2>
      {loading ? <p role="status">Loading associated people…</p> : null}
      {!loading && links.length ? (
        <ul aria-label="Linked people">
          {links.map((linked) => (
            <li key={linked.associationId}>
              <span>{linked.name}</span>
              <span className="tc-email">{linked.email}</span>
              {canWrite ? (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={"Unlink " + linked.name}
                  onClick={() => void unlink(linked)}
                >
                  Unlink
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!loading && !links.length ? <p role="status">No people linked.</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {canWrite ? (
        <form
          className="tc-relationship-picker"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            void link();
          }}
        >
          <label htmlFor="tc-contact-choice">Person to link</label>
          <input
            type="search"
            aria-label="Find a person to link"
            value={query}
            maxLength={160}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void load(query);
              }
            }}
          />
          <select
            id="tc-contact-choice"
            value={selected}
            disabled={busy || loading || !choices.length}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose a person</option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.email}
              </option>
            ))}
          </select>
          <button type="submit" disabled={busy || loading || !selected}>
            {busy ? "Saving…" : "Link person"}
          </button>
          {query ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setQuery("");
                void load("");
              }}
            >
              Clear search
            </button>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}

const profileLabels: Array<[DetailKey, string]> = details.map(([key, label]) => [key, label]);

export function CompanyDirectory() {
  const [filter, setFilter] = useState<Filter>(initial);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>({ kind: "start" });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [message, setMessage] = useState("");
  const version = useRef(0);
  const focusAction = useRef(false);
  const focusDirectory = useRef(false);
  const returnRemoveFocus = useRef(false);
  const action = useRef<HTMLButtonElement>(null);
  const removeAction = useRef<HTMLButtonElement>(null);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusRow = useRef<string | undefined>(undefined);

  function deny() {
    version.current++;
    focusAction.current = false;
    focusRow.current = undefined;
    setFilter(initial);
    setQuery("");
    setConfirmRemove(false);
    setRemoving(false);
    setRemoveError("");
    setMessage("");
    setView({ kind: "denied" });
  }

  async function load(next: Filter, companyId?: string) {
    const request = ++version.current;
    setFilter(next);
    setView({ kind: companyId ? "opening" : "loading" });
    try {
      const [permission, result] = await Promise.all([
        post("CompanyAccess", {}, access, deny),
        companyId
          ? post("GetCompany", { id: companyId }, company, deny)
          : post(
              "SearchCompanies",
              { ...next, status: next.status || undefined, query: next.query || undefined, limit },
              companyResults,
              deny,
            ),
      ]);
      if (request !== version.current) {
        return;
      }
      if ("items" in result) {
        if (next.offset && !result.items.length) {
          return void load({ ...next, offset: next.offset - limit });
        }
        setView({ kind: "list", ...result, ...permission });
      } else {
        setView({ kind: "detail", company: result, ...permission });
      }
    } catch (error) {
      if (request !== version.current) {
        return;
      }
      if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
        return;
      }
      if (companyId && error instanceof RequestError && error.status === 404) {
        setView({ kind: "missing" });
      } else {
        setView({ kind: "error", id: companyId });
      }
    }
  }

  useEffect(() => {
    void load(initial);
    window.addEventListener("pagehide", deny);
    return () => {
      // Invalidate outstanding requests during cleanup.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      version.current++;
      window.removeEventListener("pagehide", deny);
    };
  }, []);

  useEffect(() => {
    if (confirmRemove) {
      cancelRemoval.current?.focus();
    } else if (returnRemoveFocus.current && removeAction.current) {
      returnRemoveFocus.current = false;
      removeAction.current.focus();
    } else if (focusDirectory.current && view.kind === "list") {
      focusDirectory.current = false;
      heading.current?.focus();
    } else if (focusAction.current && action.current) {
      focusAction.current = false;
      action.current.focus();
    } else if (
      view.kind === "detail" ||
      view.kind === "missing" ||
      view.kind === "denied" ||
      view.kind === "uncertain"
    ) {
      heading.current?.focus();
    }
  }, [view.kind, confirmRemove]);

  function edit(record?: Company) {
    if (view.kind !== "list" && view.kind !== "detail") {
      return;
    }
    setView({
      kind: "editor",
      company: record,
      customFieldsAvailable: view.customFieldsAvailable,
      companyBusinessActivityAvailable: view.companyBusinessActivityAvailable,
      workTasksAvailable: view.workTasksAvailable,
      taskRemindersAvailable: view.taskRemindersAvailable,
      request: ++version.current,
    });
  }

  function search(status: string) {
    focusRow.current = undefined;
    setMessage("");
    void load({ status, query: query.trim(), offset: 0 });
  }

  async function removeCurrentCompany() {
    if (view.kind !== "detail" || removing) {
      return;
    }
    setRemoving(true);
    setRemoveError("");
    try {
      await post(
        "RemoveCompany",
        { id: view.company.id, revision: view.company.revision },
        company,
        deny,
      );
      setConfirmRemove(false);
      setRemoving(false);
      setMessage("Company removed. Associated people were preserved.");
      focusDirectory.current = true;
      await load(filter);
    } catch (error) {
      if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
        return;
      }
      setRemoving(false);
      setRemoveError(
        error instanceof RequestError && error.reason === "STALE_REVISION"
          ? "This company changed. Reload its current details before trying removal again."
          : error instanceof RequestError && error.status === 404
            ? "This company is no longer available. Reload the directory to check its current state."
            : "We could not confirm removal. Check the directory before trying again.",
      );
    }
  }

  const filtered = Boolean(filter.status || filter.query);
  const list = view.kind === "list" || view.kind === "loading";
  const title =
    view.kind === "detail"
      ? view.company.name
      : view.kind === "editor"
        ? view.company
          ? "Edit company"
          : "Add company"
        : "Companies";

  return (
    <section className="tancrm" aria-label="Company directory">
      {view.kind === "detail" || view.kind === "missing" ? (
        <button className="tc-back" type="button" onClick={() => void load(filter)}>
          ← Back to companies
        </button>
      ) : null}
      <div className="tc-heading">
        <h1 tabIndex={-1} ref={heading}>
          {title}
        </h1>
        {view.kind === "list" && view.canWrite ? (
          <button type="button" ref={action} className="tc-primary" onClick={() => edit()}>
            Add company
          </button>
        ) : null}
        {view.kind === "detail" && view.canWrite ? (
          <>
            <button
              type="button"
              ref={action}
              className="tc-primary"
              onClick={() => edit(view.company)}
            >
              Edit company
            </button>
            <button
              ref={removeAction}
              type="button"
              className="tc-danger"
              onClick={() => {
                setRemoveError("");
                setConfirmRemove(true);
              }}
            >
              Remove company
            </button>
          </>
        ) : null}
      </div>

      {message ? <p role="alert">{message}</p> : null}
      {view.kind === "detail" && confirmRemove ? (
        <div
          className="tc-confirm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="tc-remove-title"
          aria-describedby="tc-remove-description"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !removing) {
              setConfirmRemove(false);
              returnRemoveFocus.current = true;
            }
            if (
              event.key === "Tab" &&
              !event.shiftKey &&
              document.activeElement === confirmButton.current
            ) {
              event.preventDefault();
              cancelRemoval.current?.focus();
            }
            if (
              event.key === "Tab" &&
              event.shiftKey &&
              document.activeElement === cancelRemoval.current
            ) {
              event.preventDefault();
              confirmButton.current?.focus();
            }
          }}
        >
          <h2 id="tc-remove-title">Remove company</h2>
          <p id="tc-remove-description">
            This closes the company relationships and preserves every person and their links to
            other companies.
          </p>
          {removeError ? <p role="alert">{removeError} Removal was not retried.</p> : null}
          <div className="tc-actions">
            <button
              ref={cancelRemoval}
              type="button"
              disabled={removing}
              onClick={() => {
                setConfirmRemove(false);
                returnRemoveFocus.current = true;
              }}
            >
              Cancel removal
            </button>
            <button
              ref={confirmButton}
              type="button"
              className="tc-danger"
              disabled={removing}
              onClick={() => void removeCurrentCompany()}
            >
              {removing ? "Removing…" : "Confirm removal"}
            </button>
          </div>
        </div>
      ) : null}

      {view.kind === "editor" ? (
        <CompanyEditor
          company={view.company}
          customFieldsAvailable={view.customFieldsAvailable}
          onCancel={() => {
            focusAction.current = true;
            void load(filter, view.company?.id);
          }}
          onReload={() => void load(filter, view.company?.id)}
          onMissing={() => {
            if (view.request === version.current) {
              setView({ kind: "missing" });
            }
          }}
          onDenied={deny}
          onSaved={(saved) => {
            if (view.request === version.current) {
              setView({
                kind: "detail",
                company: saved,
                canWrite: true,
                customFieldsAvailable: view.customFieldsAvailable,
                companyBusinessActivityAvailable: view.companyBusinessActivityAvailable,
                workTasksAvailable: view.workTasksAvailable,
                taskRemindersAvailable: view.taskRemindersAvailable,
              });
            }
          }}
          onUncertain={() => {
            if (view.request === version.current) {
              setView({ kind: "uncertain" });
            }
          }}
        />
      ) : null}

      {view.kind === "uncertain" ? (
        <>
          <p role="alert">
            We could not confirm your save. Check the company directory before trying again.
          </p>
          <button type="button" onClick={() => void load(initial)}>
            Check directory
          </button>
        </>
      ) : null}
      {view.kind === "denied" ? (
        <>
          <p role="alert">Access denied. You need permission to read companies.</p>
          <button type="button" onClick={() => void load(initial)}>
            Check access
          </button>
        </>
      ) : null}
      {view.kind === "error" ? (
        <>
          <p role="alert">Unable to load companies. Check your connection and try again.</p>
          <button type="button" onClick={() => void load(filter, view.id)}>
            Retry
          </button>
        </>
      ) : null}
      {view.kind === "start" || view.kind === "opening" ? <p role="status">Loading…</p> : null}
      {view.kind === "missing" ? <p role="alert">Company no longer available.</p> : null}

      {view.kind === "detail" ? (
        <>
          <dl className="tc-profile">
            <dt>Status</dt>
            <dd>
              <Status company={view.company} />
            </dd>
            {profileLabels.map(([key, label]) =>
              view.company[key] ? (
                <div className="tc-profile-entry" key={key}>
                  <dt>{label}</dt>
                  <dd>{view.company[key]}</dd>
                </div>
              ) : null,
            )}
          </dl>
          <CustomFieldDisplay
            ownerType="company"
            ownerId={view.company.id}
            onDenied={deny}
            enabled={Boolean(view.customFieldsAvailable)}
          />
          {view.workTasksAvailable ? (
            <WorkTasks
              key={view.company.id}
              target={{ type: "company", id: view.company.id }}
              remindersAvailable={Boolean(view.taskRemindersAvailable)}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          {view.companyBusinessActivityAvailable && (
            <CompanyBusinessActivity
              key={view.company.id}
              companyId={view.company.id}
              onDenied={deny}
            />
          )}
          <CompanyContacts companyId={view.company.id} canWrite={view.canWrite} onDenied={deny} />
        </>
      ) : null}

      {list ? (
        <form
          className="tc-tools"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            search(filter.status);
          }}
        >
          <input
            type="search"
            aria-label="Search companies"
            placeholder="Search by company name or business email"
            maxLength={160}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="submit">Search</button>
          <select
            aria-label="Filter by status"
            value={filter.status}
            onChange={(event) => search(event.target.value)}
          >
            <option value="">All statuses</option>
            <option value="lead">Lead</option>
            <option value="customer">Customer</option>
          </select>
          {filtered || query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                void load(initial);
              }}
            >
              Clear filters
            </button>
          ) : null}
        </form>
      ) : null}
      {view.kind === "loading" ? <p role="status">Loading companies…</p> : null}
      {view.kind === "list" ? (
        view.items.length ? (
          <>
            <ul aria-label="Companies">
              {view.items.map((record) => (
                <li key={record.id}>
                  <button
                    type="button"
                    ref={(node) => {
                      if (node && focusRow.current === record.id) {
                        node.focus();
                        focusRow.current = undefined;
                      }
                    }}
                    onClick={() => {
                      focusRow.current = record.id;
                      void load(filter, record.id);
                    }}
                  >
                    <span className="tc-avatar" aria-hidden="true">
                      {record.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="tc-name">{record.name}</span>
                    <span className="tc-email">{record.email ?? ""}</span>
                    <Status company={record} />
                    <span aria-hidden="true" className="tc-arrow">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <nav aria-label="Company pages">
              <span role="status">Page {filter.offset / limit + 1}</span>
              {filter.offset > 0 ? (
                <button
                  type="button"
                  onClick={() => void load({ ...filter, offset: filter.offset - limit })}
                >
                  Previous
                </button>
              ) : null}
              {view.hasMore && filter.offset < 1_000_000 ? (
                <button
                  type="button"
                  onClick={() => void load({ ...filter, offset: filter.offset + limit })}
                >
                  Next
                </button>
              ) : null}
            </nav>
          </>
        ) : (
          <div className="tc-empty" role="status">
            <h2>{filtered ? "No matching companies" : "No companies yet"}</h2>
            {filtered ? (
              <p>Try a different company name, business email or status.</p>
            ) : view.canWrite ? (
              <p>Choose Add company to create your first company.</p>
            ) : null}
          </div>
        )
      ) : null}
    </section>
  );
}

const companyActivitySchema = z.object({
  items: z.array(
    z.object({ id: z.uuid(), body: z.string(), actor: z.string(), occurredAt: z.string() }),
  ),
  hasMore: z.boolean(),
});

function CompanyBusinessActivity({
  companyId,
  onDenied,
}: {
  companyId: string;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<z.infer<typeof companyActivitySchema>["items"]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setItems([]);
    setError(false);
    setBusy(true);
    post(
      "ListCompanyBusinessActivity",
      { companyId, offset: 0, limit: 25 },
      companyActivitySchema,
      onDenied,
    )
      .then((result) => {
        if (active) {
          setItems(result.items);
          setMore(result.hasMore);
        }
      })
      .catch(() => {
        if (active) {
          setError(true);
        }
      })
      .finally(() => {
        if (active) {
          setBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, [companyId, onDenied, reload]);
  async function loadMore() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await post(
        "ListCompanyBusinessActivity",
        { companyId, offset: items.length, limit: 25 },
        companyActivitySchema,
        onDenied,
      );
      setItems((prior) => [...prior, ...result.items]);
      setMore(result.hasMore);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Company business activity">
      <h3>Business activity</h3>
      <ol>
        {items.map((item) => (
          <li key={item.id}>
            {item.body} · {item.actor} · {new Date(item.occurredAt).toLocaleString()}
          </li>
        ))}
      </ol>
      {error && (
        <p role="status">
          Could not load activity.{" "}
          <button type="button" onClick={() => setReload((n) => n + 1)}>
            Reload activity
          </button>
        </p>
      )}
      {more && (
        <button type="button" disabled={busy} onClick={() => void loadMore()}>
          More activity
        </button>
      )}
    </section>
  );
}
