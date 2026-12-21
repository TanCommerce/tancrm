import type { setupIncomingFixture } from "./incoming.ts";

type Fixture = Awaited<ReturnType<typeof setupIncomingFixture>>;

export const incomingSourceDefinitions = [
  {
    name: "form submission",
    sourceId: "form-submission",
    instanceId: "form-submission-site-a",
    activityKind: "enquiry",
  },
  {
    name: "import row",
    sourceId: "import-row",
    instanceId: "import-row-site-a",
    activityKind: "import-row",
  },
  {
    name: "store event",
    sourceId: "store-event",
    instanceId: "store-event-site-a",
    activityKind: "store-event",
  },
] as const;

export function createIncomingSourceFixtures(fixture: Fixture) {
  return incomingSourceDefinitions.map((definition) => ({
    ...definition,
    adapter: fixture.createAdapter({
      sourceId: definition.sourceId,
      instanceId: definition.instanceId,
    }),
    request: (itemKey: string, overrides: Record<string, unknown> = {}) =>
      fixture.request(
        {
          itemKey,
          subject: "subject-a",
          activityKind: definition.activityKind,
          summary: `Synthetic ${definition.name} activity.`,
          ...overrides,
        },
        { sourceId: definition.sourceId },
      ),
    seedLink: (subject: string, contactId: string, state: "active" | "revoked" = "active") =>
      fixture.seedLinkForSource(subject, contactId, state, {
        siteId: "site-a",
        sourceId: definition.sourceId,
        instanceId: definition.instanceId,
      }),
  }));
}
