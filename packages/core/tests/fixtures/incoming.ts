import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { closeStore, getStorage } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { saveContact } from "../../src/contacts.ts";
import {
  activityCollection,
  identityLinkCollection,
  incomingCollection,
  marketingConsentCollection,
  portalGrantCollection,
} from "../../src/incoming-model.ts";
import { tancrmDefinition } from "../../src/definition.ts";
import { tancrm } from "../../src/index.ts";

type SourcePayload = {
  itemKey: string;
  subject: string;
  additionalSubjects?: Array<string>;
  email?: string;
  activityKind: "enquiry" | "import-row" | "store-event";
  summary: string;
  occurredAt?: string;
};

type SourceOptions = {
  sourceId: string;
  instanceId: string;
  verifyRequest: (request: Request) => Promise<unknown>;
  getSourceState: (scope: {
    siteId: string;
  }) => "active" | "revoked" | Promise<"active" | "revoked">;
};

type LinkOptions = {
  siteId: string;
  sourceId: string;
  instanceId: string;
};

type Receipt = {
  disposition: "linked" | "pending" | "dismissed";
  reason: string;
  replayed: boolean;
};

type Adapter = { receive: (request: Request) => Promise<Receipt> };
type AdapterFactory = (options: SourceOptions) => Adapter;

const now = "2026-12-21T17:00:00.000Z";
const siteA = "site-a";
const sourceId = "forms";
const instanceId = "forms-site-a";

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

export async function setupIncomingFixture() {
  await closeStore();
  const dataDir = await mkdtemp(join(tmpdir(), "tancrm-incoming-"));
  const grants = new Set<"read" | "write">(["read", "write"]);
  const sourceStates = new Map<string, "active" | "revoked">([[siteA, "active"]]);
  function configure() {
    defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
      blockTypes: [],
      dataDir,
      storage: createPgliteStorage,
      auth: { getUser: () => ({ id: "incoming-reviewer", role: "admin" }) },
      plugins: [
        tancrm({
          authorize: ({ action }) => grants.has(action),
          resolveSiteId: ({ request }) => request?.headers.get("x-test-site") ?? siteA,
          resolveSourceState: ({ siteId }) => sourceStates.get(siteId) ?? "revoked",
          resolveTaskAssigneeId: ({ siteId, assigneeRef }) =>
            siteId === siteA && assigneeRef === "staff-a" ? "site-a:staff-a" : undefined,
          resolvePortalPrincipalId: ({ siteId, principalRef }) =>
            siteId === siteA && principalRef.startsWith("host-principal-")
              ? `${siteId}:${principalRef}`
              : undefined,
        }),
      ],
      webhooks: [
        {
          url: "https://hooks.example.test/tancrm-fixture",
          events: ["document.created", "document.updated"],
          collections: ["article"],
        },
      ],
    });
  }
  configure();

  const contactA = await saveContact(
    { name: "Contact A", email: "a@example.test", status: "customer" },
    "incoming-fixture",
    undefined,
    siteA,
  );
  const contactB = await saveContact(
    { name: "Contact B", email: "b@example.test", status: "lead" },
    "incoming-fixture",
    undefined,
    siteA,
  );

  async function seedLink(
    subject: string,
    contactId: string,
    state: "active" | "revoked" = "active",
    scope: LinkOptions = { siteId: siteA, sourceId, instanceId },
  ) {
    const id = randomUUID();
    const revoked = state === "revoked";
    const doc = {
      siteId: scope.siteId,
      sourceId: scope.sourceId,
      instanceId: scope.instanceId,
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
  await seedLink("subject-b", contactB.id);
  await seedLink("subject-revoked", contactA.id, "revoked");

  const module = (await import("../../src/server.ts")) as unknown as {
    createIncomingSourceAdapter?: AdapterFactory;
  };
  const factory = module.createIncomingSourceAdapter;

  function createAdapter(overrides: Partial<SourceOptions> = {}) {
    if (!factory) {
      throw new Error("createIncomingSourceAdapter is not exported yet.");
    }
    const adapterSourceId = overrides.sourceId ?? sourceId;
    return factory({
      sourceId,
      instanceId,
      verifyRequest: async (request) => {
        if (request.headers.get("x-test-source-signature") !== `accepted:${adapterSourceId}`) {
          throw new Error("fixture authentication failed");
        }
        const payload = (await request.json()) as SourcePayload;
        return {
          ...payload,
          siteId: request.headers.get("x-test-resolved-site") ?? siteA,
        };
      },
      getSourceState: ({ siteId }) => sourceStates.get(siteId) ?? "revoked",
      ...overrides,
    });
  }

  function request(
    payload: Record<string, unknown>,
    options?: { siteId?: string; sourceId?: string; signed?: boolean },
  ) {
    const requestSourceId = options?.sourceId ?? sourceId;
    return new Request("https://host.example.test/incoming/forms", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(options?.signed === false
          ? null
          : { "x-test-source-signature": `accepted:${requestSourceId}` }),
        "x-test-resolved-site": options?.siteId ?? siteA,
      },
      body: JSON.stringify(payload),
    });
  }

  async function counts() {
    const storage = await getStorage();
    const [items, activities, links, portalGrants, consents] = await Promise.all([
      storage.queryDocuments({ collections: [incomingCollection.name], limit: 100 }),
      storage.queryDocuments({ collections: [activityCollection.name], limit: 100 }),
      storage.queryDocuments({ collections: [identityLinkCollection.name], limit: 100 }),
      storage.queryDocuments({ collections: [portalGrantCollection.name], limit: 100 }),
      storage.queryDocuments({ collections: [marketingConsentCollection.name], limit: 100 }),
    ]);
    return {
      items: items.items,
      activities: activities.items,
      links: links.items,
      portalGrants: portalGrants.items,
      consents: consents.items,
    };
  }

  function call(name: string, input: object) {
    return createCmsApiHandler()(
      new Request(`https://host.example.test/api/cms/v1/ops/${name}`, {
        method: "POST",
        headers: {
          origin: "https://host.example.test",
          "content-type": "application/json",
          "x-cms-read-mode": "edit",
        },
        body: JSON.stringify(input),
      }),
    );
  }

  async function cleanup() {
    await closeStore();
    await rm(dataDir, { recursive: true, force: true });
  }

  async function restart() {
    await closeStore();
    configure();
  }

  return {
    contactA,
    contactB,
    createAdapter,
    request,
    counts,
    call,
    cleanup,
    restart,
    sourceStates,
    grants,
    seedLinkForSource: seedLink,
  };
}

export function item(itemKey: string, overrides: Partial<SourcePayload> = {}): SourcePayload {
  return {
    itemKey,
    subject: "subject-a",
    activityKind: "enquiry",
    summary: "A synthetic CRM activity.",
    ...overrides,
  };
}
