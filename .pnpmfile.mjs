import { readFileSync } from "node:fs";

// pnpm 12 omits the version for directory snapshots. Keep the actual
// manifest version so pnpm peers check can compare the resolved peer.
export default {
  hooks: {
    afterAllResolved(lockfile) {
      const entry = lockfile.packages?.["@tanstack/cms-core@file:.tanstack-cms/core"];
      if (entry) {
        const { version } = JSON.parse(
          readFileSync(new URL("./.tanstack-cms/core/package.json", import.meta.url), "utf8"),
        );
        entry.version = version;
      }
      return lockfile;
    },
  },
};
