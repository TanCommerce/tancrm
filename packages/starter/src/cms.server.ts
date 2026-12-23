import { createMockAuthConfig, defineCms } from "@tanstack/cms-core";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { tancrm } from "tancrm";
import { definition } from "./definition.ts";
import { demoGrant } from "./demo-access.ts";

// Replace this adapter with your host's authenticated identity and site grants before deployment.
const development = import.meta.env.DEV && process.env.NODE_ENV !== "production";
const auth = development ? createMockAuthConfig() : { getUser: () => null };

export const cms = defineCms(definition, {
  blockTypes: [],
  dataDir: process.env.TANCRM_DATA_DIR ?? ".data",
  dev: development,
  auth,
  storage: createPgliteStorage,
  plugins: [
    tancrm({
      authorize: ({ userId, action }) => demoGrant(development, userId, action),
      resolveSiteId: () => (development ? "local-demo" : undefined),
    }),
  ],
});
