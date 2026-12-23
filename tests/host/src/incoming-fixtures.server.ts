import { createIncomingSourceAdapter } from "tancrm/server";

const secret = process.env.TANCRM_TEST_SESSION;
if (!secret) {
  throw new Error("Start this disposable host through the browser test runner.");
}

export const fixtureSiteId = "tancrm-test-host";

const sourceDefinitions = [
  { sourceId: "forms", instanceId: "forms-site-a", activityKind: "enquiry" },
  { sourceId: "import-row", instanceId: "import-row-site-a", activityKind: "import-row" },
  { sourceId: "store-event", instanceId: "store-event-site-a", activityKind: "store-event" },
] as const;

const activeSources = new Set(
  sourceDefinitions.map(({ sourceId, instanceId }) => `${fixtureSiteId}:${sourceId}:${instanceId}`),
);

export function currentFixtureSourceState(scope: {
  siteId: string;
  sourceId: string;
  instanceId: string;
}) {
  return activeSources.has(`${scope.siteId}:${scope.sourceId}:${scope.instanceId}`)
    ? "active"
    : undefined;
}

export const sourceAdapters = Object.freeze(
  Object.fromEntries(
    sourceDefinitions.map((definition) => [
      definition.sourceId,
      createIncomingSourceAdapter({
        sourceId: definition.sourceId,
        instanceId: definition.instanceId,
        verifyRequest: async (request) => {
          const itemKey = request.headers.get("x-tancrm-test-item");
          if (
            request.headers.get("x-tancrm-test-signature") !== `${secret}.${definition.sourceId}`
          ) {
            throw new Error("Invalid local fixture signature.");
          }
          if (!itemKey) {
            throw new Error("Missing local fixture item key.");
          }
          return {
            itemKey,
            subject: request.headers.get("x-tancrm-test-subject") ?? "unbound-host-person",
            activityKind: definition.activityKind,
            summary: `Synthetic ${definition.sourceId} activity for host composition.`,
            siteId: fixtureSiteId,
          };
        },
        getSourceState: (scope) => currentFixtureSourceState(scope) ?? "revoked",
      }),
    ]),
  ),
);

let initialized = false;

/** Seed through configured server adapters when the disposable host boots. */
export async function initializeIncomingFixtures() {
  if (initialized) {
    return;
  }
  for (const definition of sourceDefinitions) {
    const adapter = sourceAdapters[definition.sourceId];
    if (!adapter) {
      throw new Error(`Missing ${definition.sourceId} adapter fixture.`);
    }
    const request = new Request(
      `https://host.example.test/internal-fixtures/${definition.sourceId}`,
      {
        method: "POST",
        headers: {
          "x-tancrm-test-signature": `${secret}.${definition.sourceId}`,
          "x-tancrm-test-item": `host-fixture-${definition.sourceId}-v1`,
        },
      },
    );
    await adapter.receive(request);
  }
  initialized = true;
}

export function verifyHostIdentityProof(
  request: Request,
  scope: { siteId: string; sourceId: string; instanceId: string },
) {
  const subject = request.headers.get("x-tancrm-test-proof-subject");
  const signature = request.headers.get("x-tancrm-test-proof-signature");
  const key = `${scope.siteId}:${scope.sourceId}:${scope.instanceId}`;
  if (
    !subject ||
    signature !== `${secret}.${scope.sourceId}.${scope.instanceId}.${subject}` ||
    !activeSources.has(key)
  ) {
    throw new Error("Invalid local fixture identity proof.");
  }
  return {
    subject,
    proofType: "local-host-proof",
    verifierId: "local-host-fixture",
    verifiedAt: new Date().toISOString(),
  };
}
