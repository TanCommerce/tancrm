import { Donations } from "./donations.tsx";
import { StoreSync } from "./store-sync.tsx";
import { Subscribers } from "./subscribers.tsx";
import { ContactCsv } from "./contact-csv.tsx";
import { ContactPortalGrants } from "./portal-grants.tsx";
export { ClientPortal } from "./client-portal.tsx";
import { CRMReports } from "./reports.tsx";
import { ContactInvoices } from "./invoices.tsx";
import { ProposalDrafts } from "./proposal-drafts.tsx";
import { ProposalTemplates } from "./proposal-templates.tsx";
import { EventMailTemplates } from "./event-mail-templates.tsx";
import { ContactMail } from "./contact-mail.tsx";
import { ContactMailSuppression } from "./contact-mail-suppression.tsx";
import { IncomingReview } from "./incoming-review.tsx";
import { LeadForms } from "./lead-forms.tsx";
export { LeadForm } from "./lead-forms.tsx";
import { StatusSettingsEditor } from "./status-settings.tsx";
import { FeatureControls } from "./feature-controls.tsx";
import { ContactMerge } from "./contact-merge.tsx";
import { ContactListSettings } from "./contact-list-settings.tsx";
import { ContactOwner } from "./contact-owner.tsx";
import { ContactTimeline } from "./contact-timeline.tsx";
import { WorkTasks } from "./work-tasks.tsx";
import { ContactAttachments } from "./contact-attachments.tsx";

import { ContactSegments } from "./contact-segments.tsx";
import { ContactTags } from "./contact-tags.tsx";
import { DeleteContact } from "./delete-contact.tsx";

import { Editor } from "./editor.tsx";
import { EnvironmentChecks } from "./environment-checks.tsx";
import { CustomFieldDisplay } from "./custom-fields/editor.tsx";
import { ContactCompanies } from "./companies.tsx";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  access,
  defaultStatusSettings,
  contact,
  contactAddressSettings,
  contactListPreferences,
  post,
  RequestError,
  results,
} from "./api.ts";
import type {
  StatusSettings,
  ContactListPreferences,
  Contact,
  ContactAddressSettings,
} from "./api.ts";

export { CompanyDirectory } from "./companies.tsx";

interface Filter {
  query: string;
  status: string;
  offset: number;
}
const initial = { query: "", status: "", offset: 0 };
const limit = 25;
type Page = {
  kind: "list";
  items: Array<Contact>;
  hasMore: boolean;
  canWrite: boolean;
  reportsAvailable?: boolean;
  csvImportAvailable?: boolean;
  subscribersAvailable?: boolean;
  donationsAvailable?: boolean;
  storeSyncAvailable?: boolean;
  contactCsvAvailable?: boolean;
  contactListAvailable?: boolean;
  contactSegmentsAvailable?: boolean;
  leadFormsAvailable?: boolean;
  eventMailTemplatesAvailable?: boolean;
  portalGrantsAvailable?: boolean;
  proposalPdfAvailable?: boolean;
  receiptLedgerAvailable?: boolean;
  invoicesAvailable?: boolean;
  proposalIssuanceAvailable?: boolean;
  proposalDraftsAvailable?: boolean;
  proposalTemplatesAvailable?: boolean;
  incomingReviewAvailable?: boolean;
  statusSettings?: StatusSettings;
  companiesDisabled?: boolean;
  preferences?: ContactListPreferences;
  emailFreeAllowed?: boolean;
  canAssignOwner?: boolean;
  customFieldsAvailable?: boolean;
  settings: ContactAddressSettings;
};
type View =
  | Page
  | {
      kind: "editor";
      statusSettings?: StatusSettings;
      person?: Contact;
      emailFreeAllowed?: boolean;
      settings: ContactAddressSettings;
      customFieldsAvailable?: boolean;
      request: number;
    }
  | { kind: "reports" }
  | { kind: "subscribers"; canWrite: boolean }
  | { kind: "donations"; canWrite: boolean }
  | { kind: "store-sync"; canWrite: boolean }
  | { kind: "contact-csv"; canWrite: boolean; csvImportAvailable?: boolean }
  | { kind: "feature-controls" }
  | { kind: "segments"; canWrite: boolean }
  | { kind: "lead-forms"; canWrite: boolean }
  | { kind: "proposal-templates"; canWrite: boolean }
  | { kind: "event-mail-templates"; canWrite: boolean }
  | { kind: "incoming-review"; canWrite: boolean }
  | { kind: "list-settings"; preferences: ContactListPreferences; request: number }
  | { kind: "status-settings" }
  | { kind: "settings"; settings: ContactAddressSettings; request: number }
  | { kind: "merge"; person: Contact; request: number }
  | { kind: "diagnostics" }
  | { kind: "uncertain" | "loading" | "opening" | "missing" | "denied" | "start" }
  | { kind: "error"; id?: string }
  | {
      kind: "detail";
      statusSettings?: StatusSettings;
      person: Contact;
      companiesDisabled?: boolean;
      canWrite: boolean;
      contactMergeAvailable?: boolean;
      contactTimelineAvailable?: boolean;
      contactMailSuppressionAvailable?: boolean;
      contactMailAvailable?: boolean;
      contactMailConfigured?: boolean;
      eventMailTemplatesAvailable?: boolean;
      portalGrantsAvailable?: boolean;
      proposalPdfAvailable?: boolean;
      receiptLedgerAvailable?: boolean;
      invoicesAvailable?: boolean;
      proposalIssuanceAvailable?: boolean;
      proposalDraftsAvailable?: boolean;
      proposalTemplatesAvailable?: boolean;
      contactAttachmentsAvailable?: boolean;
      workTasksAvailable?: boolean;
      taskRemindersAvailable?: boolean;
      contactTagsAvailable?: boolean;
      emailFreeAllowed?: boolean;
      canAssignOwner?: boolean;
      customFieldsAvailable?: boolean;
      settings: ContactAddressSettings;
    };

function Status({
  person,
  settings = defaultStatusSettings,
}: {
  person: Contact;
  settings?: StatusSettings;
}) {
  return (
    <span className={"tc-tag tc-" + person.status}>
      {settings.statuses.find((s) => s.key === person.status)?.label ?? person.status}
    </span>
  );
}

function AddressRows({
  label,
  fields,
}: {
  label: string;
  fields: Array<[string, string | undefined]>;
}) {
  return (
    <>
      {fields.map(([name, value]) =>
        value ? (
          <Fragment key={name}>
            <dt>
              {label
                ? `${label.toLowerCase() === "second address" ? "Second" : label} ${name.toLowerCase()}`
                : name}
            </dt>
            <dd>{value}</dd>
          </Fragment>
        ) : null,
      )}
    </>
  );
}

function AddressSettingsEditor({
  settings,
  onCancel,
  onReload,
  onSaved,
  onDenied,
  onUncertain,
}: {
  settings: ContactAddressSettings;
  onCancel: () => void;
  onReload: () => void;
  onSaved: () => void;
  onDenied: () => void;
  onUncertain: () => void;
}) {
  const [enabled, setEnabled] = useState(settings.secondAddressEnabled);
  const [label, setLabel] = useState(settings.secondAddressLabel);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string>();
  const busy = useRef(false);
  const id = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    const normalizedLabel = label.trim();
    if (!normalizedLabel || normalizedLabel.length > 80) {
      setError("Enter a label of 1 to 80 characters.");
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(undefined);
    try {
      await post(
        "UpdateContactAddressSettings",
        {
          secondAddressEnabled: enabled,
          secondAddressLabel: normalizedLabel,
          revision: settings.revision,
        },
        contactAddressSettings,
        onDenied,
      );
      onSaved();
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      if (error_ instanceof RequestError && error_.reason === "STALE_REVISION") {
        setSaving(false);
        setStale(true);
        return;
      }
      onUncertain();
    }
  }

  return (
    <form
      className="tc-editor tc-settings-editor"
      autoComplete="off"
      noValidate
      onSubmit={(e) => void submit(e)}
    >
      <label className="tc-check" htmlFor={id + "enabled"}>
        <input
          id={id + "enabled"}
          type="checkbox"
          checked={enabled}
          disabled={saving || stale}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        Enable second address
      </label>
      <label htmlFor={id + "label"}>Second address label</label>
      <input
        id={id + "label"}
        value={label}
        maxLength={80}
        readOnly={saving || stale}
        onChange={(event) => setLabel(event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? id + "error" : undefined}
      />
      {error ? (
        <p id={id + "error"} role="alert">
          {error}
        </p>
      ) : null}
      {stale ? (
        <p role="alert">These settings changed. Reload the current settings before trying again.</p>
      ) : null}
      <div className="tc-actions">
        <button className="tc-primary" type="submit" disabled={saving || stale}>
          {saving ? "Saving…" : "Save address settings"}
        </button>
        {stale ? (
          <button type="button" onClick={onReload}>
            Reload current settings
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

export function ContactDirectory() {
  const [filter, setFilter] = useState<Filter>(initial);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>({ kind: "start" });
  const version = useRef(0);
  const focusAction = useRef(false);
  const action = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusRow = useRef<string | undefined>(undefined);

  function deny() {
    version.current++;
    focusAction.current = false;
    focusRow.current = undefined;
    setFilter(initial);
    setQuery("");
    setView({ kind: "denied" });
  }
  async function load(next: Filter, id?: string) {
    const request = ++version.current;
    setFilter(next);
    setView({ kind: id ? "opening" : "loading" });
    try {
      const permission = await post("ContactAccess", {}, access, deny);
      if (request !== version.current) {
        return;
      }
      const preferences =
        !id && permission.contactListAvailable
          ? await post("GetContactListPreferences", {}, contactListPreferences, deny)
          : undefined;
      if (request !== version.current) {
        return;
      }
      const [data, settings] = await Promise.all([
        id
          ? post("GetContact", { id }, contact, deny)
          : post(
              "SearchContacts",
              { ...next, status: next.status || undefined, limit, sort: preferences?.sort },
              results,
              deny,
            ),
        post("GetContactAddressSettings", {}, contactAddressSettings, deny),
      ]);
      if (request !== version.current) {
        return;
      }
      if ("items" in data) {
        if (next.offset && !data.items.length) {
          return void load({ ...next, offset: next.offset - limit });
        }
        setView({ kind: "list", ...data, ...permission, settings, preferences });
      } else {
        setView({ kind: "detail", person: data, ...permission, settings });
      }
    } catch (error) {
      if (request !== version.current) {
        return;
      }
      if (id && error instanceof RequestError && error.status === 404) {
        setView({ kind: "missing" });
      } else {
        setView({ kind: "error", id });
      }
    }
  }
  useEffect(() => {
    void load(initial);
    // Clear private state before a page can enter the browser's back-forward cache.
    window.addEventListener("pagehide", deny);
    return () => {
      // Invalidate requests started since the effect ran.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      version.current++;
      window.removeEventListener("pagehide", deny);
    };
  }, []);
  useEffect(() => {
    if (focusAction.current && action.current) {
      focusAction.current = false;
      action.current.focus();
    } else if (
      view.kind === "detail" ||
      view.kind === "settings" ||
      view.kind === "diagnostics" ||
      view.kind === "missing" ||
      view.kind === "denied" ||
      view.kind === "uncertain"
    ) {
      heading.current?.focus();
    }
  }, [view.kind]);

  function edit(person?: Contact) {
    if (view.kind !== "list" && view.kind !== "detail") {
      return;
    }
    setView({
      kind: "editor",
      person,
      settings: view.settings,
      statusSettings: view.statusSettings,
      customFieldsAvailable: view.customFieldsAvailable,
      emailFreeAllowed: view.emailFreeAllowed,
      request: ++version.current,
    });
  }
  function editAddressSettings(settings: ContactAddressSettings) {
    setView({ kind: "settings", settings, request: ++version.current });
  }
  function search(status: string) {
    focusRow.current = undefined;
    void load({ status, query: query.trim(), offset: 0 });
  }
  const filtered = Boolean(filter.status || filter.query);
  const list = view.kind === "list" || view.kind === "loading";
  const title =
    view.kind === "detail"
      ? view.person.name
      : view.kind === "editor"
        ? view.person
          ? "Edit contact"
          : "Add contact"
        : view.kind === "settings"
          ? "Contact address settings"
          : view.kind === "diagnostics"
            ? "CRM environment checks"
            : "Contacts";
  return (
    <section className="tancrm" aria-label="Contact directory">
      {view.kind === "detail" || view.kind === "missing" ? (
        <button className="tc-back" type="button" onClick={() => void load(filter)}>
          ← Back to contacts
        </button>
      ) : null}
      <div className="tc-heading">
        <h1 tabIndex={-1} ref={heading}>
          {title}
        </h1>
        {view.kind === "list" && view.canWrite ? (
          <>
            <button type="button" ref={action} className="tc-primary" onClick={() => edit()}>
              Add contact
            </button>
            {view.preferences ? (
              <button
                type="button"
                onClick={() =>
                  setView({
                    kind: "list-settings",
                    preferences: view.preferences!,
                    request: ++version.current,
                  })
                }
              >
                List preferences
              </button>
            ) : null}
            {view.contactListAvailable ? (
              <button
                type="button"
                onClick={() => {
                  version.current++;
                  setView({ kind: "status-settings" });
                }}
              >
                Status settings
              </button>
            ) : null}
            <button type="button" onClick={() => editAddressSettings(view.settings)}>
              Address settings
            </button>
          </>
        ) : null}
        {view.kind === "list" && view.donationsAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "donations", canWrite: view.canWrite });
            }}
          >
            Donations
          </button>
        ) : null}
        {view.kind === "list" && view.storeSyncAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "store-sync", canWrite: view.canWrite });
            }}
          >
            Store synchronization
          </button>
        ) : null}
        {view.kind === "list" && view.subscribersAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "subscribers", canWrite: view.canWrite });
            }}
          >
            Subscribers
          </button>
        ) : null}
        {view.kind === "list" && view.contactCsvAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({
                kind: "contact-csv",
                canWrite: view.canWrite,
                csvImportAvailable: view.csvImportAvailable,
              });
            }}
          >
            Contact CSV
          </button>
        ) : null}
        {view.kind === "list" && view.reportsAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "reports" });
            }}
          >
            CRM reports
          </button>
        ) : null}
        {view.kind === "list" && view.canWrite && view.contactListAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "feature-controls" });
            }}
          >
            Feature controls
          </button>
        ) : null}
        {view.kind === "list" && view.incomingReviewAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "incoming-review", canWrite: view.canWrite });
            }}
          >
            Review incoming
          </button>
        ) : null}
        {view.kind === "list" && view.proposalTemplatesAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "proposal-templates", canWrite: view.canWrite });
            }}
          >
            Proposal templates
          </button>
        ) : null}
        {view.kind === "list" && view.eventMailTemplatesAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "event-mail-templates", canWrite: view.canWrite });
            }}
          >
            Mail templates
          </button>
        ) : null}
        {view.kind === "list" && view.leadFormsAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "lead-forms", canWrite: view.canWrite });
            }}
          >
            Lead forms
          </button>
        ) : null}
        {view.kind === "list" && view.contactSegmentsAvailable ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "segments", canWrite: view.canWrite });
            }}
          >
            Contact segments
          </button>
        ) : null}
        {view.kind === "list" ? (
          <button
            type="button"
            onClick={() => {
              version.current++;
              setView({ kind: "diagnostics" });
            }}
          >
            Environment checks
          </button>
        ) : null}
        {view.kind === "detail" && view.canWrite ? (
          <>
            <button
              type="button"
              ref={action}
              className="tc-primary"
              onClick={() => edit(view.person)}
            >
              Edit contact
            </button>
            {view.contactMergeAvailable ? (
              <button
                type="button"
                onClick={() =>
                  setView({ kind: "merge", person: view.person, request: ++version.current })
                }
              >
                Merge contact
              </button>
            ) : null}
          </>
        ) : null}
      </div>
      {view.kind === "editor" ? (
        <Editor
          person={view.person}
          statusSettings={view.statusSettings}
          emailFreeAllowed={view.emailFreeAllowed}
          customFieldsAvailable={view.customFieldsAvailable}
          secondAddressEnabled={view.settings.secondAddressEnabled}
          secondAddressLabel={view.settings.secondAddressLabel}
          onCancel={() => {
            focusAction.current = true;
            void load(filter, view.person?.id);
          }}
          onReload={() => void load(filter, view.person?.id)}
          onDenied={deny}
          onSaved={(person) => {
            if (view.request === version.current) {
              void load(filter, person.id);
            }
          }}
          onMissing={() => {
            if (view.request === version.current) {
              setView({ kind: "missing" });
            }
          }}
          onUncertain={() => {
            if (view.request === version.current) {
              setView({ kind: "uncertain" });
            }
          }}
        />
      ) : null}
      {view.kind === "donations" ? (
        <Donations canWrite={view.canWrite} onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "store-sync" ? (
        <StoreSync canWrite={view.canWrite} onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "subscribers" ? (
        <Subscribers canWrite={view.canWrite} onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "contact-csv" ? (
        <ContactCsv
          canWrite={view.canWrite}
          importAvailable={view.csvImportAvailable}
          onClose={() => void load(filter)}
          onDenied={deny}
        />
      ) : null}
      {view.kind === "reports" ? (
        <CRMReports onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "feature-controls" ? (
        <FeatureControls onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "incoming-review" ? (
        <IncomingReview
          canWrite={view.canWrite}
          onClose={() => void load(filter)}
          onDenied={deny}
        />
      ) : null}
      {view.kind === "proposal-templates" ? (
        <ProposalTemplates
          canWrite={view.canWrite}
          onClose={() => void load(filter)}
          onDenied={deny}
        />
      ) : null}
      {view.kind === "event-mail-templates" ? (
        <EventMailTemplates
          canWrite={view.canWrite}
          onClose={() => void load(filter)}
          onDenied={deny}
        />
      ) : null}
      {view.kind === "lead-forms" ? (
        <LeadForms canWrite={view.canWrite} onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "segments" ? (
        <ContactSegments
          canWrite={view.canWrite}
          onClose={() => void load(filter)}
          onDenied={deny}
        />
      ) : null}
      {view.kind === "merge" ? (
        <ContactMerge
          primary={view.person}
          onCancel={() => void load(filter, view.person.id)}
          onDone={() => void load(filter, view.person.id)}
          onDenied={deny}
        />
      ) : null}
      {view.kind === "status-settings" ? (
        <StatusSettingsEditor onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "diagnostics" ? (
        <EnvironmentChecks onClose={() => void load(filter)} onDenied={deny} />
      ) : null}
      {view.kind === "list-settings" ? (
        <ContactListSettings
          settings={view.preferences}
          onCancel={() => void load(filter)}
          onReload={() => void load(filter)}
          onDenied={deny}
          onSaved={() => {
            if (view.request === version.current) {
              void load({ ...filter, offset: 0 });
            }
          }}
          onUncertain={() => {
            if (view.request === version.current) {
              setView({ kind: "uncertain" });
            }
          }}
        />
      ) : null}
      {view.kind === "settings" ? (
        <AddressSettingsEditor
          settings={view.settings}
          onCancel={() => {
            focusAction.current = true;
            void load(filter);
          }}
          onReload={() => void load(filter)}
          onDenied={deny}
          onSaved={() => {
            if (view.request === version.current) {
              void load(filter);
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
            We could not confirm your save. Check the directory before trying again.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              void load(initial);
            }}
          >
            Check directory
          </button>
        </>
      ) : null}
      {view.kind === "denied" ? (
        <>
          <p role="alert">Access denied. You need permission to read contacts.</p>
          <button type="button" onClick={() => void load(initial)}>
            Check access
          </button>
        </>
      ) : null}
      {view.kind === "error" ? (
        <>
          <p role="alert">Unable to load contacts. Check your connection and try again.</p>
          <button type="button" onClick={() => void load(filter, view.id)}>
            Retry
          </button>
        </>
      ) : null}
      {view.kind === "start" || view.kind === "opening" ? <p role="status">Loading…</p> : null}
      {view.kind === "missing" ? <p role="alert">Contact no longer available.</p> : null}
      {view.kind === "detail" ? (
        <>
          <dl className="tc-profile">
            <dt>Primary email</dt>
            <dd>{view.person.email || "No primary email"}</dd>
            {view.person.aliases?.length ? (
              <>
                <dt>Email aliases</dt>
                <dd>{view.person.aliases.join(", ")}</dd>
              </>
            ) : null}
            <dt>Status</dt>
            <dd>
              <Status person={view.person} settings={view.statusSettings} />
            </dd>
            <AddressRows
              label=""
              fields={[
                ["Address line 1", view.person.address1],
                ["Address line 2", view.person.address2],
                ["City", view.person.city],
                ["County", view.person.county],
                ["Postcode", view.person.postcode],
                ["Country", view.person.country],
              ]}
            />
            {view.settings.secondAddressEnabled ? (
              <AddressRows
                label={view.settings.secondAddressLabel}
                fields={[
                  ["Address line 1", view.person.secondaryAddress1],
                  ["Address line 2", view.person.secondaryAddress2],
                  ["City", view.person.secondaryCity],
                  ["County", view.person.secondaryCounty],
                  ["Postcode", view.person.secondaryPostcode],
                  ["Country", view.person.secondaryCountry],
                ]}
              />
            ) : null}
          </dl>
          <ContactOwner
            key={view.person.id + ":" + view.person.revision}
            person={view.person}
            canAssign={Boolean(view.canWrite && view.canAssignOwner)}
            onReload={() => void load(filter, view.person.id)}
            onDenied={deny}
            onUncertain={() => {
              version.current++;
              setView({ kind: "uncertain" });
            }}
          />
          {view.contactMailAvailable ? (
            <ContactMail
              key={view.person.id}
              person={view.person}
              templatesAvailable={Boolean(view.eventMailTemplatesAvailable)}
              configured={Boolean(view.contactMailConfigured)}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          {view.contactMailSuppressionAvailable ? (
            <ContactMailSuppression
              key={view.person.id}
              contactId={view.person.id}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          {view.portalGrantsAvailable ? (
            <ContactPortalGrants
              key={view.person.id}
              contactId={view.person.id}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          {view.invoicesAvailable ? (
            <ContactInvoices
              key={view.person.id}
              contactId={view.person.id}
              canWrite={view.canWrite}
              ledgerAvailable={Boolean(view.receiptLedgerAvailable)}
              onDenied={deny}
            />
          ) : null}
          {view.proposalDraftsAvailable ? (
            <ProposalDrafts
              key={view.person.id}
              contactId={view.person.id}
              canWrite={view.canWrite}
              canIssue={Boolean(view.proposalIssuanceAvailable)}
              canPdf={Boolean(view.proposalPdfAvailable)}
              canInvoice={Boolean(view.invoicesAvailable)}
              onDenied={deny}
            />
          ) : null}
          {view.contactTimelineAvailable ? (
            <ContactTimeline
              key={view.person.id}
              contactId={view.person.id}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          {view.workTasksAvailable ? (
            <WorkTasks
              key={view.person.id}
              target={{ type: "contact", id: view.person.id }}
              remindersAvailable={Boolean(view.taskRemindersAvailable)}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          {view.contactAttachmentsAvailable ? (
            <ContactAttachments
              key={view.person.id}
              contactId={view.person.id}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          <CustomFieldDisplay
            ownerType="contact"
            ownerId={view.person.id}
            onDenied={deny}
            secondaryEnabled={view.settings.secondAddressEnabled}
            enabled={Boolean(view.customFieldsAvailable)}
          />
          {view.contactTagsAvailable ? (
            <ContactTags
              key={view.person.id}
              contactId={view.person.id}
              canWrite={view.canWrite}
              onDenied={deny}
            />
          ) : null}
          {!view.companiesDisabled ? (
            <ContactCompanies contactId={view.person.id} canWrite={view.canWrite} onDenied={deny} />
          ) : null}
          {view.canWrite ? (
            <DeleteContact
              person={view.person}
              onDenied={deny}
              onDeleted={() => void load(filter)}
              onReload={() => void load(filter)}
            />
          ) : null}
        </>
      ) : null}
      {list ? (
        <form
          className="tc-tools"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            search(filter.status);
          }}
        >
          <input
            type="search"
            aria-label="Search contacts"
            placeholder="Search by name or email"
            maxLength={160}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="submit">Search</button>
          <select
            aria-label="Filter by status"
            value={filter.status}
            onChange={(e) => search(e.target.value)}
          >
            <option value="">All statuses</option>
            {(view.kind === "list"
              ? (view.statusSettings ?? defaultStatusSettings)
              : defaultStatusSettings
            ).statuses.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
                {s.active ? "" : " (retired)"}
              </option>
            ))}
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
      {view.kind === "loading" ? <p role="status">Loading contacts…</p> : null}
      {view.kind === "list" ? (
        view.items.length ? (
          <>
            <ul aria-label="Contacts">
              {view.items.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    ref={(node) => {
                      if (node && focusRow.current === person.id) {
                        node.focus();
                        focusRow.current = undefined;
                      }
                    }}
                    onClick={() => {
                      focusRow.current = person.id;
                      void load(filter, person.id);
                    }}
                  >
                    <span className="tc-avatar" aria-hidden="true">
                      {person.name.slice(0, 1).toUpperCase()}
                    </span>
                    {(view.preferences?.columns ?? ["name", "email", "status"]).map((column) =>
                      column === "name" ? (
                        <span key={column} className="tc-name">
                          {person.name}
                        </span>
                      ) : column === "email" ? (
                        <span key={column} className="tc-email">
                          {person.email}
                        </span>
                      ) : (
                        <Status key={column} person={person} settings={view.statusSettings} />
                      ),
                    )}
                    <span aria-hidden="true" className="tc-arrow">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <nav aria-label="Contact pages">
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
            <h2>{filtered ? "No matching contacts" : "No contacts yet"}</h2>
            {filtered ? (
              <p>Try a different name, email or status.</p>
            ) : view.canWrite ? (
              <p>Choose Add contact to register your first lead.</p>
            ) : null}
          </div>
        )
      ) : null}
    </section>
  );
}

export { CustomFieldSettings } from "./custom-fields/settings.tsx";
