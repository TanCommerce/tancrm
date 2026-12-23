import { getCmsConfig } from "@tanstack/cms-core";
import type { CmsWebhook } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import { tancrmDefinition } from "./definition.ts";

type StorageCapabilities = { name: string; transactionMode?: string; readOnly?: boolean };
type HookScope = Pick<CmsWebhook, "collections" | "events">;
type EnvironmentInput = {
  authentication: boolean;
  site: boolean;
  collections: ReadonlyArray<string>;
  webhooks?: ReadonlyArray<HookScope>;
  storage: () => Promise<StorageCapabilities>;
};

const remedies = {
  authentication: "Configure a trusted CMS session user resolver.",
  site: "Configure a trusted CRM site resolver for this staff session.",
  storage: "Configure writable atomic CMS Postgres storage and verify the connection.",
  webhooks: "Exclude private CRM collections from CMS webhooks.",
} as const;

export async function evaluateEnvironment(input: EnvironmentInput) {
  let storageReady = false;
  try {
    const storage = await input.storage();
    storageReady =
      storage.name === "postgres" && storage.transactionMode === "atomic" && !storage.readOnly;
  } catch {
    // Storage errors can contain credentials or connection details.
  }
  const webhookReady = !(input.webhooks ?? []).some(
    (hook) =>
      (!hook.events || hook.events.length > 0) &&
      (!hook.collections || hook.collections.some((name) => input.collections.includes(name))),
  );
  const states = {
    authentication: input.authentication,
    site: input.site,
    storage: storageReady,
    webhooks: webhookReady,
  };
  return (Object.keys(states) as Array<keyof typeof states>).map((id) => ({
    id,
    state: states[id] ? ("ready" as const) : ("action-required" as const),
    message: states[id] ? "Configured." : remedies[id],
  }));
}

export async function checkEnvironment(siteReady: boolean) {
  const config = getCmsConfig();
  return {
    checks: await evaluateEnvironment({
      authentication: Boolean(config.auth?.getUser),
      site: siteReady,
      collections: (tancrmDefinition.collections ?? []).map((collection) => collection.name),
      webhooks: config.webhooks,
      storage: () => getStorage(),
    }),
  };
}
