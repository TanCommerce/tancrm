import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { contact, post, RequestError, defaultStatusSettings } from "./api.ts";
import type { StatusSettings, Contact } from "./api.ts";
import { CustomFieldControls, useCustomFieldEditor } from "./custom-fields/editor.tsx";

interface Props {
  person?: Contact;
  statusSettings?: StatusSettings;
  emailFreeAllowed?: boolean;
  secondAddressEnabled: boolean;
  customFieldsAvailable?: boolean;
  secondAddressLabel: string;
  onReload: () => void;
  onMissing: () => void;
  onCancel: () => void;
  onSaved: (person: Contact) => void;
  onUncertain: () => void;
  onDenied: () => void;
}
const address = z.email().max(254);

export function Editor({
  person,
  statusSettings = defaultStatusSettings,
  emailFreeAllowed = false,
  secondAddressEnabled,
  customFieldsAvailable = false,
  secondAddressLabel,
  onReload,
  onMissing,
  onCancel,
  onSaved,
  onUncertain,
  onDenied,
}: Props) {
  const [name, setName] = useState(person?.name ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [aliases, setAliases] = useState(person?.aliases?.join("\n") ?? "");
  const [status, setStatus] = useState<string>(person?.status ?? statusSettings.defaultStatus);
  const [address1, setAddress1] = useState(person?.address1 ?? "");
  const [address2, setAddress2] = useState(person?.address2 ?? "");
  const [city, setCity] = useState(person?.city ?? "");
  const [county, setCounty] = useState(person?.county ?? "");
  const [postcode, setPostcode] = useState(person?.postcode ?? "");
  const [country, setCountry] = useState(person?.country ?? "");
  const [secondaryAddress1, setSecondaryAddress1] = useState(person?.secondaryAddress1 ?? "");
  const [secondaryAddress2, setSecondaryAddress2] = useState(person?.secondaryAddress2 ?? "");
  const [secondaryCity, setSecondaryCity] = useState(person?.secondaryCity ?? "");
  const [secondaryCounty, setSecondaryCounty] = useState(person?.secondaryCounty ?? "");
  const [secondaryPostcode, setSecondaryPostcode] = useState(person?.secondaryPostcode ?? "");
  const [secondaryCountry, setSecondaryCountry] = useState(person?.secondaryCountry ?? "");
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const busy = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const id = useId();
  const custom = useCustomFieldEditor(
    "contact",
    person?.id,
    onDenied,
    secondAddressEnabled,
    customFieldsAvailable,
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    const aliasList = aliases
      .split(/\n/)
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    const draft = {
      ...(aliases !== (person?.aliases?.join("\n") ?? "") ? { aliases: aliasList } : null),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      status,
      address1: address1.trim(),
      address2: address2.trim(),
      city: city.trim(),
      county: county.trim(),
      postcode: postcode.trim(),
      country: country.trim(),
      // Keep hidden second-address values in the complete contact form payload.
      secondaryAddress1: secondaryAddress1.trim(),
      secondaryAddress2: secondaryAddress2.trim(),
      secondaryCity: secondaryCity.trim(),
      secondaryCounty: secondaryCounty.trim(),
      secondaryPostcode: secondaryPostcode.trim(),
      secondaryCountry: secondaryCountry.trim(),
    };
    const issues = {
      name: draft.name ? undefined : "Enter a name.",
      email:
        (!draft.email && (emailFreeAllowed || person?.email === "")) ||
        address.safeParse(draft.email).success
          ? undefined
          : "Enter a valid email address.",
    };
    setErrors(issues);
    if (issues.name || issues.email) {
      (issues.name ? nameField : emailField).current?.focus();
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
    try {
      const saved = person
        ? await post(
            "UpdateContact",
            {
              ...draft,
              ...(customFields.length ? { customFields } : null),
              id: person.id,
              revision: person.revision,
            },
            contact,
            onDenied,
          )
        : await post(
            "CreateContact",
            { ...draft, ...(customFields.length ? { customFields } : null) },
            contact,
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
        custom.setMessage("Check the contact fields and aliases and try again.");
        return;
      }
      if (error instanceof RequestError && error.reason === "EMAIL_IN_USE") {
        busy.current = false;
        setSaving(false);
        setErrors({ email: "A contact already uses this primary email or alias." });
        emailField.current?.focus();
        return;
      }
      if (person && error instanceof RequestError) {
        if (error.status === 404) {
          onMissing();
          return;
        }
        if (error.reason === "STALE_REVISION") {
          setSaving(false);
          setStale(true);
          return;
        }
      }
      onUncertain();
    }
  }
  return (
    <form className="tc-editor" autoComplete="off" noValidate onSubmit={(e) => void submit(e)}>
      <label htmlFor={id + "name"}>Name</label>
      <input
        id={id + "name"}
        autoFocus
        ref={nameField}
        readOnly={saving || stale}
        required
        value={name}
        maxLength={160}
        onChange={(e) => setName(e.target.value)}
        aria-invalid={!!errors.name}
        aria-describedby={errors.name ? id + "name-error" : undefined}
      />
      {errors.name ? (
        <p id={id + "name-error"} role="alert">
          {errors.name}
        </p>
      ) : null}
      <label htmlFor={id + "email"}>Primary email</label>
      <input
        id={id + "email"}
        ref={emailField}
        readOnly={saving || stale}
        required={!emailFreeAllowed && person?.email !== ""}
        type="email"
        value={email}
        maxLength={254}
        onChange={(e) => setEmail(e.target.value)}
        aria-invalid={!!errors.email}
        aria-describedby={errors.email ? id + "email-error" : undefined}
      />
      {errors.email ? (
        <p id={id + "email-error"} role="alert">
          {errors.email}
        </p>
      ) : null}
      <label htmlFor={id + "status"}>Status</label>
      <select
        id={id + "status"}
        value={status}
        disabled={saving || stale}
        onChange={(e) => setStatus(e.target.value)}
      >
        {statusSettings.statuses
          .filter((s) => s.active || s.key === person?.status)
          .map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
              {s.active ? "" : " (retired)"}
            </option>
          ))}
      </select>
      <fieldset>
        <legend>Main address</legend>
        <label htmlFor={id + "address1"}>Address line 1</label>
        <input
          id={id + "address1"}
          readOnly={saving || stale}
          value={address1}
          maxLength={200}
          onChange={(e) => setAddress1(e.target.value)}
        />
        <label htmlFor={id + "address2"}>Address line 2</label>
        <input
          id={id + "address2"}
          readOnly={saving || stale}
          value={address2}
          maxLength={200}
          onChange={(e) => setAddress2(e.target.value)}
        />
        <label htmlFor={id + "city"}>City</label>
        <input
          id={id + "city"}
          readOnly={saving || stale}
          value={city}
          maxLength={120}
          onChange={(e) => setCity(e.target.value)}
        />
        <label htmlFor={id + "county"}>County</label>
        <input
          id={id + "county"}
          readOnly={saving || stale}
          value={county}
          maxLength={120}
          onChange={(e) => setCounty(e.target.value)}
        />
        <label htmlFor={id + "postcode"}>Postcode</label>
        <input
          id={id + "postcode"}
          readOnly={saving || stale}
          value={postcode}
          maxLength={40}
          onChange={(e) => setPostcode(e.target.value)}
        />
        <label htmlFor={id + "country"}>Country</label>
        <input
          id={id + "country"}
          readOnly={saving || stale}
          value={country}
          maxLength={120}
          onChange={(e) => setCountry(e.target.value)}
        />
      </fieldset>
      {secondAddressEnabled ? (
        <fieldset>
          <legend>{secondAddressLabel}</legend>
          <label htmlFor={id + "secondary-address1"}>{secondAddressLabel} address line 1</label>
          <input
            id={id + "secondary-address1"}
            readOnly={saving || stale}
            value={secondaryAddress1}
            maxLength={200}
            onChange={(e) => setSecondaryAddress1(e.target.value)}
          />
          <label htmlFor={id + "secondary-address2"}>{secondAddressLabel} address line 2</label>
          <input
            id={id + "secondary-address2"}
            readOnly={saving || stale}
            value={secondaryAddress2}
            maxLength={200}
            onChange={(e) => setSecondaryAddress2(e.target.value)}
          />
          <label htmlFor={id + "secondary-city"}>{secondAddressLabel} city</label>
          <input
            id={id + "secondary-city"}
            readOnly={saving || stale}
            value={secondaryCity}
            maxLength={120}
            onChange={(e) => setSecondaryCity(e.target.value)}
          />
          <label htmlFor={id + "secondary-county"}>{secondAddressLabel} county</label>
          <input
            id={id + "secondary-county"}
            readOnly={saving || stale}
            value={secondaryCounty}
            maxLength={120}
            onChange={(e) => setSecondaryCounty(e.target.value)}
          />
          <label htmlFor={id + "secondary-postcode"}>{secondAddressLabel} postcode</label>
          <input
            id={id + "secondary-postcode"}
            readOnly={saving || stale}
            value={secondaryPostcode}
            maxLength={40}
            onChange={(e) => setSecondaryPostcode(e.target.value)}
          />
          <label htmlFor={id + "secondary-country"}>{secondAddressLabel} country</label>
          <input
            id={id + "secondary-country"}
            readOnly={saving || stale}
            value={secondaryCountry}
            maxLength={120}
            onChange={(e) => setSecondaryCountry(e.target.value)}
          />
        </fieldset>
      ) : null}
      <label htmlFor={id + "aliases"}>Email aliases, one per line</label>
      <textarea
        id={id + "aliases"}
        value={aliases}
        readOnly={saving || stale}
        maxLength={12_750}
        onChange={(event) => setAliases(event.target.value)}
      />
      <CustomFieldControls editor={custom} disabled={saving || stale} />
      {stale ? (
        <p role="alert">
          This contact changed. Copy any details you want to keep. Reloading will discard your
          draft.
        </p>
      ) : null}
      <div className="tc-actions">
        <button
          className="tc-primary"
          type="submit"
          disabled={saving || stale || custom.state === "error" || custom.state === "denied"}
        >
          {saving ? "Saving…" : "Save contact"}
        </button>
        {stale ? (
          <button type="button" onClick={onReload}>
            Reload current contact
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
