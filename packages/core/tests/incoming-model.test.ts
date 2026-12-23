import { beforeAll, expect, it } from "vite-plus/test";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { listCollectionsMeta } from "@tanstack/cms-core/server";
import { tancrmDefinition } from "../src/definition.ts";
import * as incomingModel from "../src/incoming-model.ts";

const privateNames = [
  "tancrm_identity_link",
  "tancrm_incoming",
  "tancrm_activity",
  "tancrm_portal_grant",
  "tancrm_marketing_consent",
];

beforeAll(() => {
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
  });
});

it("registers each incoming record as a private system collection", () => {
  const collections = new Map(
    (tancrmDefinition.collections ?? []).map((item) => [item.name, item]),
  );
  expect([...collections.keys()]).toEqual(expect.arrayContaining(privateNames));

  for (const name of privateNames) {
    expect(collections.get(name)).toMatchObject({
      system: true,
      access: { read: [], write: [], create: [], update: [], publish: [], delete: [] },
    });
  }
  expect(listCollectionsMeta().map(({ name }) => name)).toEqual([]);
});

it("keeps portal grants and consent events tied to contact IDs with bounded fields", () => {
  const collections = new Map(
    (tancrmDefinition.collections ?? []).map((item) => [item.name, item]),
  );
  const portalGrant = collections.get("tancrm_portal_grant");
  const marketingConsent = collections.get("tancrm_marketing_consent");

  expect(portalGrant?.fields.map(({ name }) => name)).toEqual([
    "siteId",
    "contactId",
    "principalId",
    "state",
    "createdAt",
    "createdBy",
    "revokedAt",
    "revokedBy",
  ]);
  expect(marketingConsent?.fields.map(({ name }) => name)).toEqual([
    "siteId",
    "contactId",
    "eventKey",
    "purpose",
    "channel",
    "decision",
    "occurredAt",
    "recordedAt",
    "sourceId",
    "actorId",
    "addressHash",
    "evidenceRef",
  ]);
  expect(portalGrant?.fields.map(({ name }) => name)).not.toContain("email");
  expect(marketingConsent?.fields.map(({ name }) => name)).not.toContain("email");
  expect(listCollectionsMeta().map(({ name }) => name)).toEqual([]);
});

it("requires attributed grant state and evidence-backed consent decisions", () => {
  const portalGrantSchema = Reflect.get(incomingModel, "portalGrantSchema") as
    | { safeParse: (value: unknown) => { success: boolean } }
    | undefined;
  const consentSchema = Reflect.get(incomingModel, "marketingConsentEventSchema") as
    | { safeParse: (value: unknown) => { success: boolean } }
    | undefined;
  expect(portalGrantSchema).toBeDefined();
  expect(consentSchema).toBeDefined();
  if (!portalGrantSchema || !consentSchema) {
    return;
  }

  const portalGrant = {
    id: "00000000-0000-4000-8000-000000000001",
    siteId: "site-a",
    contactId: "00000000-0000-4000-8000-000000000002",
    principalId: "host-principal-a",
    state: "active",
    createdAt: "2026-12-21T17:00:00.000Z",
    createdBy: "staff-a",
  };
  expect(portalGrantSchema.safeParse(portalGrant).success).toBe(true);
  expect(
    portalGrantSchema.safeParse({ ...portalGrant, principalId: "a@example.test" }).success,
  ).toBe(false);
  expect(portalGrantSchema.safeParse({ ...portalGrant, state: "revoked" }).success).toBe(false);
  expect(
    portalGrantSchema.safeParse({
      ...portalGrant,
      state: "revoked",
      revokedAt: "2026-12-21T17:01:00.000Z",
      revokedBy: "staff-a",
      email: "new-owner@example.test",
    }).success,
  ).toBe(false);

  const consent = {
    id: "00000000-0000-4000-8000-000000000003",
    siteId: "site-a",
    contactId: "00000000-0000-4000-8000-000000000002",
    eventKey: "staff-request-001",
    purpose: "product-updates",
    channel: "email",
    decision: "granted",
    occurredAt: "2026-12-21T17:00:00.000Z",
    recordedAt: "2026-12-21T17:00:00.000Z",
    sourceId: "staff",
    actorId: "staff-a",
    evidenceRef: "evidence:form-receipt-001",
  };
  expect(consentSchema.safeParse(consent).success).toBe(true);
  expect(consentSchema.safeParse({ ...consent, evidenceRef: undefined }).success).toBe(false);
  expect(consentSchema.safeParse({ ...consent, email: "new-owner@example.test" }).success).toBe(
    false,
  );
  expect(consentSchema.safeParse({ ...consent, evidenceRef: "a@example.test" }).success).toBe(
    false,
  );
  expect(consentSchema.safeParse({ ...consent, sourceId: "forms" }).success).toBe(false);
});

it("rejects email addresses as source identity subjects", () => {
  const envelopeSchema = Reflect.get(incomingModel, "incomingEnvelopeSchema") as
    | { safeParse: (value: unknown) => { success: boolean } }
    | undefined;
  const proofSchema = Reflect.get(incomingModel, "identityProofSchema") as
    | { safeParse: (value: unknown) => { success: boolean } }
    | undefined;
  expect(envelopeSchema).toBeDefined();
  expect(proofSchema).toBeDefined();
  if (!envelopeSchema || !proofSchema) {
    return;
  }

  expect(
    envelopeSchema.safeParse({
      siteId: "site-a",
      itemKey: "subject-email-001",
      subject: "person@example.test",
      activityKind: "enquiry",
      summary: "Email is evidence, not a stable subject.",
    }).success,
  ).toBe(false);
  expect(
    proofSchema.safeParse({
      subject: "person@example.test",
      proofType: "verified-id",
      verifierId: "host-verifier",
      verifiedAt: "2026-12-21T17:00:00.000Z",
    }).success,
  ).toBe(false);
});
