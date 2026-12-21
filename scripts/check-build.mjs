import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Exercise the packed exports outside the monorepo so workspace resolution cannot mask a broken entry.
const root = fileURLToPath(new URL("../", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "tancrm-consumer-"));
const cms = (name) => "file:cms-" + name + ".tgz";
const run = (command, args, cwd = work) => execFileSync(command, args, { cwd, stdio: "inherit" });
try {
  for (const name of ["core", "api", "store-postgres"]) {
    run("tar", [
      "-czf",
      join(work, "cms-" + name + ".tgz"),
      "-C",
      join(root, ".tanstack-cms"),
      name,
    ]);
  }
  run("pnpm", ["pack", "--out", join(work, "tancrm.tgz")], join(root, "packages/core"));
  writeFileSync(
    join(work, "package.json"),
    JSON.stringify({
      private: true,
      packageManager: "pnpm@12.29.0",
      type: "module",
      dependencies: {
        tancrm: "file:tancrm.tgz",
        "@tanstack/cms-core": cms("core"),
        "@tanstack/cms-api": cms("api"),
        "@tanstack/cms-store-postgres": cms("store-postgres"),
        "@electric-sql/pglite": "^0.6.1",
      },
    }),
  );
  writeFileSync(
    join(work, "pnpm-workspace.yaml"),
    "overrides:\n  '@tanstack/cms-core': " + JSON.stringify(cms("core")) + "\n",
  );
  copyFileSync(join(root, "scripts", "consumer.mjs"), join(work, "consumer.mjs"));
  run("pnpm", ["install", "--ignore-scripts", "--prefer-offline"]);
  run("pnpm", ["peers", "check"]);
  run(process.execPath, ["consumer.mjs"]);
  writeFileSync(
    join(work, "consumer.ts"),
    `
 import {tancrm} from "tancrm";
 import {tancrmDefinition} from "tancrm/definition";
 import {defineCms} from "@tanstack/cms-core";
 import {defineCmsDefinition} from "@tanstack/cms-core/definition";
 const definition=defineCmsDefinition({collections:[],plugins:[tancrmDefinition]});
 defineCms(definition,{blockTypes:[],plugins:[tancrm({authorize:({userId,action})=>userId==="reader" && action==="read"})]});
 `,
  );
  run(
    "pnpm",
    [
      "exec",
      "tsrs",
      "--ignoreConfig",
      "--noEmit",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "ES2023",
      "--skipLibCheck",
      join(work, "consumer.ts"),
    ],
    root,
  );
  process.stdout.write("Packed TanCRM consumer passed.\n");
} finally {
  rmSync(work, { recursive: true, force: true });
}
