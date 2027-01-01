import { defineCms } from "@tanstack/cms-core";
import { createPostgresStorage } from "@tanstack/cms-store-postgres";
import pg from "pg";
import { tancrm } from "tancrm";
import { definition } from "./definition.ts";
import { stagingStaff } from "./staff.server.ts";

const { TANCRM_DATABASE_URL, TANCRM_STAFF_JSON } = process.env;
if (!TANCRM_DATABASE_URL || !TANCRM_STAFF_JSON) {
  throw new Error("Set TANCRM_DATABASE_URL and TANCRM_STAFF_JSON before starting the pilot.");
}
const staff = stagingStaff(TANCRM_STAFF_JSON);
const pool = new pg.Pool({ connectionString: TANCRM_DATABASE_URL, max: 5 });

export function authenticate(request: Request) {
  return staff.authenticate(request);
}

export const cms = defineCms(definition, {
  blockTypes: [],
  storage: () => createPostgresStorage({ pool }),
  auth: {
    getUser({ request }) {
      const member = authenticate(request);
      return member ? { id: member.id, role: "editor" } : null;
    },
  },
  plugins: [
    tancrm({
      authorize: ({ userId, action }) => staff.allows(userId, action),
      resolveSiteId: ({ userId }) => staff.site(userId),
    }),
  ],
});
