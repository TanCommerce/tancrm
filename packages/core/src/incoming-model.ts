import { defineCollection } from "@tanstack/cms-core/definition";
import { z } from "zod";

const boundedUtf8 = (maxBytes: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((value) => new TextEncoder().encode(value).byteLength <= maxBytes, {
      message: `Must be at most ${maxBytes} UTF-8 bytes.`,
    });

export const opaqueReferenceSchema = (maxBytes: number) =>
  boundedUtf8(maxBytes).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, {
    message: "Must be an opaque reference without personal data.",
  });
export const normalizedIdentifierSchema = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9._-]{0,63}$/);

const actorId = boundedUtf8(128);
const sourceId = z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/);
const instanceId = boundedUtf8(128);
const siteId = boundedUtf8(255);
const subject = boundedUtf8(255).refine((value) => !value.includes("@"), {
  message: "Stable source subjects cannot be email addresses.",
});
const isoTimestamp = z.iso.datetime({ offset: true });
const privateField = { read: [], write: [] } as const;
const activityKinds = ["enquiry", "import-row", "store-event"] as const;
const dispositions = ["linked", "pending", "dismissed"] as const;
const incomingReasons = [
  "verified",
  "email-only",
  "unbound",
  "ambiguous",
  "revoked",
  "contradictory",
] as const;

export const sourceContextSchema = z.strictObject({
  siteId,
  sourceId,
  instanceId,
  state: z.enum(["active", "revoked"]),
});

export const incomingEnvelopeSchema = z.strictObject({
  siteId,
  itemKey: boundedUtf8(255),
  subject,
  additionalSubjects: z
    .array(subject)
    .max(4)
    .refine((values) => new Set(values).size === values.length, {
      message: "Additional source identities must be distinct.",
    })
    .default([]),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
  activityKind: z.enum(activityKinds),
  summary: boundedUtf8(4096),
  occurredAt: isoTimestamp.optional(),
});

export const identityProofSchema = z.strictObject({
  subject,
  proofType: boundedUtf8(64),
  verifierId: boundedUtf8(128),
  verifiedAt: isoTimestamp,
});

const reviewDecisionSchema = z
  .strictObject({
    action: z.enum(["link", "dismiss"]),
    actor: actorId,
    at: isoTimestamp,
    contactId: z.uuid().optional(),
    reason: boundedUtf8(512).optional(),
  })
  .superRefine((decision, context) => {
    if (decision.action === "link" && !decision.contactId) {
      context.addIssue({ code: "custom", message: "A linked review needs a contact." });
    }
    if (decision.action === "dismiss" && decision.contactId) {
      context.addIssue({ code: "custom", message: "A dismissed review cannot name a contact." });
    }
  });

export const identityLinkSchema = z
  .strictObject({
    id: z.uuid(),
    siteId,
    sourceId,
    instanceId,
    subject,
    contactId: z.uuid(),
    proofType: boundedUtf8(64),
    verifierId: boundedUtf8(128),
    verifiedAt: isoTimestamp,
    state: z.enum(["active", "revoked"]),
    createdAt: isoTimestamp,
    createdBy: actorId,
    revokedAt: isoTimestamp.optional(),
    revokedBy: actorId.optional(),
  })
  .superRefine((link, context) => {
    const hasRevocation = Boolean(link.revokedAt && link.revokedBy);
    if ((link.state === "revoked") !== hasRevocation) {
      context.addIssue({ code: "custom", message: "Revocation state and attribution must agree." });
    }
  });

export const incomingSchema = z
  .strictObject({
    id: z.uuid(),
    siteId,
    sourceId,
    instanceId,
    itemKey: boundedUtf8(255),
    subject,
    additionalSubjects: z
      .array(subject)
      .max(4)
      .refine((values) => new Set(values).size === values.length, {
        message: "Additional source identities must be distinct.",
      }),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
    activityKind: z.enum(activityKinds),
    summary: boundedUtf8(4096),
    occurredAt: isoTimestamp.optional(),
    payloadDigest: z.string().regex(/^[a-f0-9]{64}$/),
    disposition: z.enum(dispositions),
    reason: z.enum(incomingReasons),
    activityId: z.uuid().optional(),
    receivedAt: isoTimestamp,
    reviewDecision: reviewDecisionSchema.optional(),
  })
  .superRefine((item, context) => {
    if (item.disposition === "linked" && !item.activityId) {
      context.addIssue({ code: "custom", message: "A linked item needs one activity ID." });
    }
    if (item.disposition !== "linked" && item.activityId) {
      context.addIssue({ code: "custom", message: "Only a linked item may name an activity." });
    }
    if (item.disposition === "pending" && item.reviewDecision) {
      context.addIssue({ code: "custom", message: "A pending item cannot have a final review." });
    }
    if (item.disposition === "dismissed" && item.reviewDecision?.action !== "dismiss") {
      context.addIssue({ code: "custom", message: "Dismissal needs an attributed decision." });
    }
    if (
      item.disposition === "linked" &&
      item.reviewDecision &&
      item.reviewDecision.action !== "link"
    ) {
      context.addIssue({ code: "custom", message: "A linked review must record a link decision." });
    }
  });

export const activitySchema = z.strictObject({
  id: z.uuid(),
  siteId,
  sourceId,
  instanceId,
  incomingId: z.uuid(),
  contactId: z.uuid(),
  activityKind: z.enum(activityKinds),
  summary: boundedUtf8(4096),
  occurredAt: isoTimestamp,
  receivedAt: isoTimestamp,
});

export const portalGrantSchema = z
  .strictObject({
    id: z.uuid(),
    siteId,
    contactId: z.uuid(),
    principalId: opaqueReferenceSchema(128),
    state: z.enum(["active", "revoked"]),
    createdAt: isoTimestamp,
    createdBy: actorId,
    revokedAt: isoTimestamp.optional(),
    revokedBy: actorId.optional(),
  })
  .superRefine((grant, context) => {
    const hasRevocation = Boolean(grant.revokedAt && grant.revokedBy);
    if ((grant.state === "revoked") !== hasRevocation) {
      context.addIssue({ code: "custom", message: "Grant state and attribution must agree." });
    }
  });

export const marketingConsentEventSchema = z
  .strictObject({
    id: z.uuid(),
    siteId,
    contactId: z.uuid(),
    eventKey: opaqueReferenceSchema(128),
    purpose: normalizedIdentifierSchema,
    channel: normalizedIdentifierSchema,
    decision: z.enum(["granted", "declined", "withdrawn"]),
    occurredAt: isoTimestamp,
    recordedAt: isoTimestamp,
    sourceId,
    actorId: actorId.optional(),
    evidenceRef: opaqueReferenceSchema(128),
    addressHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .superRefine((event, context) => {
    const staffAction = event.sourceId === "staff";
    if (staffAction !== Boolean(event.actorId)) {
      context.addIssue({
        code: "custom",
        message: "Consent source and actor attribution must agree.",
      });
    }
  });

export const verifiedMarketingConsentSchema = z.strictObject({
  subject,
  eventKey: opaqueReferenceSchema(128),
  purpose: normalizedIdentifierSchema,
  channel: normalizedIdentifierSchema,
  decision: z.enum(["granted", "declined", "withdrawn"]),
  occurredAt: isoTimestamp,
  evidenceRef: opaqueReferenceSchema(128),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
});

export type SourceContext = z.output<typeof sourceContextSchema>;
export type IncomingEnvelope = z.output<typeof incomingEnvelopeSchema>;
export type VerifiedIdentityProof = z.output<typeof identityProofSchema>;
export type IdentityLink = z.output<typeof identityLinkSchema>;
export type Incoming = z.output<typeof incomingSchema>;
export type Activity = z.output<typeof activitySchema>;
export type PortalGrant = z.output<typeof portalGrantSchema>;
export type MarketingConsentEvent = z.output<typeof marketingConsentEventSchema>;
export type VerifiedMarketingConsent = z.output<typeof verifiedMarketingConsentSchema>;

const collectionAccess = {
  read: [],
  write: [],
  create: [],
  update: [],
  publish: [],
  delete: [],
} as const;

export function privateSystemCollection(config: Parameters<typeof defineCollection>[0]) {
  return defineCollection({
    ...config,
    system: true,
    access: collectionAccess,
    hooks: {
      preValidate() {
        throw new Error("TanCRM private records are managed by server services.");
      },
    },
  });
}

export const identityLinkCollection = privateSystemCollection({
  name: "tancrm_identity_link",
  label: "CRM identity links",
  titleField: "state",
  fields: [
    { name: "siteId", label: "Site", type: "text", required: true, access: privateField },
    { name: "sourceId", label: "Source", type: "text", required: true, access: privateField },
    {
      name: "instanceId",
      label: "Source instance",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "subject",
      label: "Source subject",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "contactId",
      label: "Contact ID",
      type: "text",
      required: true,
      access: privateField,
    },
    { name: "proofType", label: "Proof type", type: "text", required: true, access: privateField },
    {
      name: "verifierId",
      label: "Verifier",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "verifiedAt",
      label: "Verified at",
      type: "datetime",
      required: true,
      access: privateField,
    },
    {
      name: "state",
      label: "State",
      type: "select",
      required: true,
      options: ["active", "revoked"],
      access: privateField,
    },
    {
      name: "createdAt",
      label: "Created at",
      type: "datetime",
      required: true,
      access: privateField,
    },
    {
      name: "createdBy",
      label: "Created by",
      type: "text",
      required: true,
      access: privateField,
    },
    { name: "revokedAt", label: "Revoked at", type: "datetime", access: privateField },
    { name: "revokedBy", label: "Revoked by", type: "text", access: privateField },
  ],
});

export const incomingCollection = privateSystemCollection({
  name: "tancrm_incoming",
  label: "CRM incoming activity",
  titleField: "activityKind",
  fields: [
    { name: "siteId", label: "Site", type: "text", required: true, access: privateField },
    { name: "sourceId", label: "Source", type: "text", required: true, access: privateField },
    {
      name: "instanceId",
      label: "Source instance",
      type: "text",
      required: true,
      access: privateField,
    },
    { name: "itemKey", label: "Source item", type: "text", required: true, access: privateField },
    {
      name: "subject",
      label: "Source subject",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "additionalSubjects",
      label: "Additional source identities",
      type: "json",
      required: true,
      defaultValue: [],
      access: privateField,
    },
    { name: "email", label: "Email evidence", type: "email", access: privateField },
    {
      name: "activityKind",
      label: "Activity type",
      type: "select",
      required: true,
      options: [...activityKinds],
      access: privateField,
    },
    {
      name: "summary",
      label: "Activity summary",
      type: "textarea",
      required: true,
      access: privateField,
    },
    { name: "occurredAt", label: "Occurred at", type: "datetime", access: privateField },
    {
      name: "payloadDigest",
      label: "Payload digest",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "disposition",
      label: "Disposition",
      type: "select",
      required: true,
      options: [...dispositions],
      access: privateField,
    },
    {
      name: "reason",
      label: "Reason",
      type: "select",
      required: true,
      options: [...incomingReasons],
      access: privateField,
    },
    { name: "activityId", label: "Activity ID", type: "text", access: privateField },
    {
      name: "receivedAt",
      label: "Received at",
      type: "datetime",
      required: true,
      access: privateField,
    },
    { name: "reviewDecision", label: "Review decision", type: "json", access: privateField },
  ],
});

export const activityCollection = privateSystemCollection({
  name: "tancrm_activity",
  label: "CRM activity",
  titleField: "activityKind",
  fields: [
    { name: "siteId", label: "Site", type: "text", required: true, access: privateField },
    { name: "sourceId", label: "Source", type: "text", required: true, access: privateField },
    {
      name: "instanceId",
      label: "Source instance",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "incomingId",
      label: "Incoming item ID",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "contactId",
      label: "Contact ID",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "activityKind",
      label: "Activity type",
      type: "select",
      required: true,
      options: [...activityKinds],
      access: privateField,
    },
    {
      name: "summary",
      label: "Activity summary",
      type: "textarea",
      required: true,
      access: privateField,
    },
    {
      name: "occurredAt",
      label: "Occurred at",
      type: "datetime",
      required: true,
      access: privateField,
    },
    {
      name: "receivedAt",
      label: "Received at",
      type: "datetime",
      required: true,
      access: privateField,
    },
  ],
});

export const portalGrantCollection = privateSystemCollection({
  name: "tancrm_portal_grant",
  label: "CRM portal grants",
  titleField: "state",
  fields: [
    { name: "siteId", label: "Site", type: "text", required: true, access: privateField },
    { name: "contactId", label: "Contact ID", type: "text", required: true, access: privateField },
    {
      name: "principalId",
      label: "Host principal ID",
      type: "text",
      required: true,
      access: privateField,
    },
    {
      name: "state",
      label: "State",
      type: "select",
      required: true,
      options: ["active", "revoked"],
      access: privateField,
    },
    {
      name: "createdAt",
      label: "Created at",
      type: "datetime",
      required: true,
      access: privateField,
    },
    { name: "createdBy", label: "Created by", type: "text", required: true, access: privateField },
    { name: "revokedAt", label: "Revoked at", type: "datetime", access: privateField },
    { name: "revokedBy", label: "Revoked by", type: "text", access: privateField },
  ],
});

export const marketingConsentCollection = privateSystemCollection({
  name: "tancrm_marketing_consent",
  label: "CRM marketing consent history",
  titleField: "decision",
  fields: [
    { name: "siteId", label: "Site", type: "text", required: true, access: privateField },
    { name: "contactId", label: "Contact ID", type: "text", required: true, access: privateField },
    { name: "eventKey", label: "Event key", type: "text", required: true, access: privateField },
    { name: "purpose", label: "Purpose", type: "text", required: true, access: privateField },
    { name: "channel", label: "Channel", type: "text", required: true, access: privateField },
    {
      name: "decision",
      label: "Decision",
      type: "select",
      required: true,
      options: ["granted", "declined", "withdrawn"],
      access: privateField,
    },
    {
      name: "occurredAt",
      label: "Decision time",
      type: "datetime",
      required: true,
      access: privateField,
    },
    {
      name: "recordedAt",
      label: "Recorded at",
      type: "datetime",
      required: true,
      access: privateField,
    },
    { name: "sourceId", label: "Source", type: "text", required: true, access: privateField },
    { name: "actorId", label: "Actor ID", type: "text", access: privateField },
    { name: "addressHash", label: "Address binding", type: "text", access: privateField },
    {
      name: "evidenceRef",
      label: "Evidence reference",
      type: "text",
      required: true,
      access: privateField,
    },
  ],
});

export const incomingCollections = [
  identityLinkCollection,
  incomingCollection,
  activityCollection,
  portalGrantCollection,
  marketingConsentCollection,
] as const;
