import { createHash } from "node:crypto";
import { z } from "zod";
import type { MarketingConsentEvent } from "./incoming-model.ts";

export const consentEmail = z.string().trim().toLowerCase().max(254).pipe(z.email());
export function consentAddressHash(site: string, contact: string, email: string) {
  return createHash("sha256")
    .update(JSON.stringify([site, contact, consentEmail.parse(email)]))
    .digest("hex");
}
export function effectiveEmailConsent(
  events: Array<MarketingConsentEvent>,
  site: string,
  contact: string,
  email: string,
  purpose: string,
  now: string,
) {
  if (!consentEmail.safeParse(email).success) {
    return false;
  }
  const relevant = events.filter(
    (e) =>
      e.siteId === site &&
      e.contactId === contact &&
      e.purpose === purpose &&
      e.channel === "email",
  );
  if (!relevant.length || relevant.some((e) => Date.parse(e.occurredAt) > Date.parse(now))) {
    return false;
  }
  const latest = relevant.reduce((time, e) => Math.max(time, Date.parse(e.occurredAt)), -Infinity);
  const decisions = relevant.filter((e) => Date.parse(e.occurredAt) === latest);
  const hash = consentAddressHash(site, contact, email);
  return (
    decisions.length > 0 &&
    decisions.every((e) => e.decision === "granted" && e.addressHash === hash)
  );
}
