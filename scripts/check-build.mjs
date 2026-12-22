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
  copyFileSync(
    join(root, "scripts", "consumer-workflows.mjs"),
    join(work, "consumer-workflows.mjs"),
  );
  run("pnpm", ["install", "--ignore-scripts", "--prefer-offline"]);
  run("pnpm", ["peers", "check"]);
  copyFileSync(join(root, "scripts", "consumer-identity.mjs"), join(work, "consumer-identity.mjs"));
  copyFileSync(
    join(root, "scripts", "consumer-portability.mjs"),
    join(work, "consumer-portability.mjs"),
  );
  copyFileSync(join(root, "scripts", "consumer-store.mjs"), join(work, "consumer-store.mjs"));
  copyFileSync(join(root, "scripts", "consumer-api.mjs"), join(work, "consumer-api.mjs"));
  copyFileSync(
    join(root, "scripts", "consumer-native-bundles.mjs"),
    join(work, "consumer-native-bundles.mjs"),
  );
  run(process.execPath, ["consumer.mjs"]);
  writeFileSync(
    join(work, "consumer.ts"),
    `
 import {tancrm} from "tancrm";
 import {tancrmDefinition} from "tancrm/definition";
 import {getCustomFieldConfiguration,saveCustomFieldConfiguration,bindLegacyContactToSite,exportPublicCmsContent} from "tancrm/server";
 import {defineCms} from "@tanstack/cms-core";
 import {defineCmsDefinition} from "@tanstack/cms-core/definition";
 void getCustomFieldConfiguration;
 void saveCustomFieldConfiguration;
 void bindLegacyContactToSite;
 void exportPublicCmsContent;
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

  // Install the optional screen only after verifying the headless consumer.
  run("pnpm", ["pack", "--out", join(work, "react.tgz")], join(root, "packages/react"));
  run("pnpm", [
    "add",
    "--ignore-scripts",
    "--prefer-offline",
    "file:react.tgz",
    "react@19.3.1",
    "react-dom@19.3.1",
    "@types/react@19.3.4",
  ]);
  run("pnpm", ["peers", "check"]);
  writeFileSync(
    join(work, "screen.mjs"),
    `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    import { createElement } from "react";
    import { renderToString } from "react-dom/server";
    import { CompanyDirectory, ContactDirectory } from "@tancrm/react";
    const html = renderToString(createElement(ContactDirectory));
    assert.match(html, /Contact directory/);
    assert.doesNotMatch(html, /Add contact|Edit contact|@example/);
    const companyHtml = renderToString(createElement(CompanyDirectory));
    assert.match(companyHtml, /Companies/);
    assert.doesNotMatch(companyHtml, /Add company|Edit company|@example/);
    const style = new URL(import.meta.resolve("@tancrm/react/styles.css"));
    assert.match(readFileSync(style, "utf8"), /\\.tancrm/);
  `,
  );
  run(process.execPath, ["screen.mjs"]);
  process.stdout.write("Packed React consumer passed.\n");
} finally {
  rmSync(work, { recursive: true, force: true });
}
