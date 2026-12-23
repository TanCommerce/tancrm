import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { closeStore, deleteDocument, getStorage } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { createIncomingSourceAdapter } from "../../src/server.ts";
import { saveContact } from "../../src/contacts.ts";
import {
  activityCollection,
  identityLinkCollection,
  incomingCollection,
} from "../../src/incoming-model.ts";
import { tancrmDefinition } from "../../src/definition.ts";
import { tancrm } from "../../src/index.ts";

const origin = "https://host.example.test";
const siteA = "site-a";
const sourceId = "forms";
const instanceId = "forms-site-a";
const now = "2026-12-21T17:00:00.000Z";

function index(id: string) {
  return {
    published: false,
    locale: "en",
    slug: null,
    title: id,
    publishAt: null,
    unpublishAt: null,
    deletedAt: null,
  } as const;
}

export async function setupIncomingReviewFixture() {
  await closeStore();
  const dataDir = await mkdtemp(join(tmpdir(), "tancrm-incoming-review-"));
  const crmGrants = new Map<string, Set<"read" | "write">>();
  const sourceStates = new Map<string, "active" | "revoked">([
    [siteA, "active"],
    ["site-b", "active"],
  ]);
  let resolveSourceState: (scope: {
    siteId: string;
    sourceId: string;
    instanceId: string;
  }) => "active" | "revoked" | undefined = ({ siteId }) => sourceStates.get(siteId);

  const tancrmOptions = {
    resolveContactMailTransport: ({ siteId }: { siteId: string }) =>
      siteId === siteA ? "test-mail" : undefined,
    authorize: ({ userId, action }: { userId: string; action: "read" | "write" }) =>
      crmGrants.get(userId)?.has(action) ?? false,
    resolveSiteId: ({ request }: { request?: Request }) =>
      request?.headers.get("x-test-site") ?? siteA,
    resolveSourceState: (scope: { siteId: string; sourceId: string; instanceId: string }) =>
      resolveSourceState(scope),
    resolvePortalPrincipalId: ({
      siteId,
      principalRef,
    }: {
      siteId: string;
      principalRef: string;
    }) =>
      siteId === siteA && principalRef.startsWith("host-principal-")
        ? `${siteId}:${principalRef}`
        : undefined,
    verifyIdentityProof: (request: Request, scope: { siteId: string }) => {
      if (
        request.headers.get("x-test-proof-signature") !== "accepted" ||
        request.headers.get("x-test-proof-expired") === "true" ||
        scope.siteId !== siteA
      ) {
        throw new Error("fixture identity proof was not verified");
      }
      const subject = request.headers.get("x-test-proof-subject");
      if (!subject) {
        throw new Error("fixture identity subject is missing");
      }
      return {
        subject,
        ...(request.headers.get("x-test-proof-ambiguous") === "true"
          ? { additionalSubjects: ["competing-subject"] }
          : null),
        proofType: "fixture-source-proof",
        verifierId: "fixture-verifier",
        verifiedAt: now,
      };
    },
  } as Parameters<typeof tancrm>[0] & {
    resolveSiteId: (context: { request?: Request }) => string;
    verifyIdentityProof: (request: Request, scope: { siteId: string }) => unknown;
  };

  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir,
    roles: {
      test_none: [],
      test_read: ["content.read"],
      test_write: ["content.write"],
      test_both: ["content.read", "content.write"],
    },
    storage: createPgliteStorage,
    webhooks: [
      {
        url: "https://hooks.example.test/tancrm-review-fixture",
        events: ["document.created", "document.updated"],
        collections: ["article"],
      },
    ],
    auth: {
      getUser: ({ request }) => {
        const id = request?.headers.get("x-test-user");
        if (!id) {
          return null;
        }
        return { id, role: request?.headers.get("x-test-role") ?? "test_both" };
      },
    },
    plugins: [tancrm(tancrmOptions)],
  });

  const contactA = await saveContact(
    { name: "Review Contact A", email: "a@example.test", status: "customer" },
    "review-fixture",
    undefined,
    siteA,
  );
  const contactB = await saveContact(
    { name: "Review Contact B", email: "b@example.test", status: "lead" },
    "review-fixture",
    undefined,
    siteA,
  );

  async function seedLink(
    subject: string,
    contactId: string,
    state: "active" | "revoked" = "active",
    siteId = siteA,
    id = randomUUID(),
  ) {
    const revoked = state === "revoked";
    const doc = {
      siteId,
      sourceId,
      instanceId,
      subject,
      contactId,
      proofType: "fixture-signed-subject",
      verifierId: "fixture-verifier",
      verifiedAt: now,
      state,
      createdAt: now,
      createdBy: "fixture-owner",
      ...(revoked ? { revokedAt: now, revokedBy: "fixture-owner" } : null),
    };
    const storage = await getStorage();
    await storage.transaction(async (tx) => {
      await tx.lockCollection?.(identityLinkCollection.name);
      await tx.putDocument(
        { collection: identityLinkCollection.name, id, doc, updatedAt: now },
        index(id),
      );
    });
    return id;
  }

  await seedLink("subject-a", contactA.id);

  function sourceAdapter() {
    return createIncomingSourceAdapter({
      sourceId,
      instanceId,
      verifyRequest: async (request) => {
        if (request.headers.get("x-test-source-signature") !== "accepted:forms") {
          throw new Error("fixture authentication failed");
        }
        return {
          ...((await request.json()) as Record<string, unknown>),
          siteId: request.headers.get("x-test-source-site") ?? siteA,
        };
      },
      getSourceState: ({ siteId }) => sourceStates.get(siteId) ?? "revoked",
    });
  }

  async function createPending(
    itemKey: string,
    overrides: Record<string, unknown> = {},
    siteId = siteA,
  ) {
    const adapter = sourceAdapter();
    const response = await adapter.receive(
      new Request(origin + "/incoming/forms", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-test-source-signature": "accepted:forms",
          "x-test-source-site": siteId,
        },
        body: JSON.stringify({
          itemKey,
          subject: "unbound-subject",
          email: "a@example.test",
          activityKind: "enquiry",
          summary: `Synthetic pending item ${itemKey}.`,
          ...overrides,
        }),
      }),
    );
    if (response.disposition !== "pending") {
      throw new Error("Review fixture expected a pending item.");
    }
    const storage = await getStorage();
    const rows = await storage.queryDocuments({
      collections: [incomingCollection.name],
      where: [
        { field: "siteId", value: siteId, scalar: true },
        { field: "sourceId", value: sourceId, scalar: true },
        { field: "instanceId", value: instanceId, scalar: true },
        { field: "itemKey", value: itemKey, scalar: true },
      ],
      limit: 1,
    });
    if (!rows.items[0]) {
      throw new Error("Review fixture item was not stored.");
    }
    return rows.items[0].id;
  }

  function setGrants(userId: string, actions: ReadonlyArray<"read" | "write">) {
    crmGrants.set(userId, new Set(actions));
  }

  function setSourceStateResolver(
    resolver: (scope: {
      siteId: string;
      sourceId: string;
      instanceId: string;
    }) => "active" | "revoked" | undefined,
  ) {
    resolveSourceState = resolver;
  }

  function call(
    name: string,
    input: object,
    options?: {
      userId?: string;
      cmsRole?: string;
      siteId?: string;
      proofSubject?: string;
      proofSigned?: boolean;
      proofExpired?: boolean;
      proofAmbiguous?: boolean;
    },
  ) {
    return createCmsApiHandler()(
      new Request(new URL("/api/cms/v1/ops/" + name, origin), {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "x-cms-read-mode": "edit",
          ...(options?.userId ? { "x-test-user": options.userId } : null),
          ...(options?.cmsRole ? { "x-test-role": options.cmsRole } : null),
          ...(options?.siteId ? { "x-test-site": options.siteId } : null),
          ...(options?.proofSigned === false ? null : { "x-test-proof-signature": "accepted" }),
          ...(options?.proofSubject
            ? { "x-test-proof-subject": options.proofSubject }
            : { "x-test-proof-subject": "fixture-proof-subject" }),
          ...(options?.proofExpired ? { "x-test-proof-expired": "true" } : null),
          ...(options?.proofAmbiguous ? { "x-test-proof-ambiguous": "true" } : null),
        },
        body: JSON.stringify(input),
      }),
    );
  }

  async function snapshot() {
    const storage = await getStorage();
    const [items, activities, links] = await Promise.all([
      storage.queryDocuments({ collections: [incomingCollection.name], limit: 1000 }),
      storage.queryDocuments({ collections: [activityCollection.name], limit: 1000 }),
      storage.queryDocuments({ collections: [identityLinkCollection.name], limit: 1000 }),
    ]);
    const a = await storage.getDocument("tancrm_contact", contactA.id);
    const b = await storage.getDocument("tancrm_contact", contactB.id);
    return { items: items.items, activities: activities.items, links: links.items, a, b };
  }

  async function cleanup() {
    await closeStore();
    await rm(dataDir, { recursive: true, force: true });
  }

  async function createInactiveContact() {
    const contact = await saveContact(
      {
        name: "Review Inactive Contact",
        email: `${randomUUID()}@example.test`,
        status: "lead",
      },
      "review-fixture",
    );
    await deleteDocument("tancrm_contact", contact.id, { actor: "review-fixture" });
    return contact;
  }

  return {
    contactA,
    contactB,
    sourceStates,
    setGrants,
    setSourceStateResolver,
    call,
    createPending,
    seedLink,
    snapshot,
    createInactiveContact,
    cleanup,
  };
}
