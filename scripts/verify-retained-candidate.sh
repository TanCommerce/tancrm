#!/bin/sh
set -e
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
artifacts=${1:-"$root/.release-artifacts"}
cms=${2:-"$root/.tanstack-cms"}
work=$(mktemp -d /tmp/tancrm-retained-XXXXXX)
trap 'rm -rf "$work"' EXIT
cp "$artifacts/tancrm.tgz" "$work/tancrm.tgz"
cp "$artifacts/tancrm-react.tgz" "$work/react.tgz"
cp "$root/scripts/consumer.mjs" "$root/scripts/consumer-workflows.mjs" "$root/scripts/consumer-identity.mjs" "$root/scripts/consumer-portability.mjs" "$root/scripts/consumer-store.mjs" "$root/scripts/consumer-api.mjs" "$root/scripts/consumer-native-bundles.mjs" "$work/"
for name in core api store-postgres; do
  tar -czf "$work/cms-$name.tgz" -C "$cms" "$name"
done
cd "$work"
cat > package.json <<'JSON'
{"private":true,"type":"module","packageManager":"pnpm@12.29.0","dependencies":{"tancrm":"file:tancrm.tgz","@tancrm/react":"file:react.tgz","@tanstack/cms-core":"file:cms-core.tgz","@tanstack/cms-api":"file:cms-api.tgz","@tanstack/cms-store-postgres":"file:cms-store-postgres.tgz","@electric-sql/pglite":"^0.6.1","react":"19.3.1","react-dom":"19.3.1"}}
JSON
cat > pnpm-workspace.yaml <<'YAML'
overrides:
  '@tanstack/cms-core': 'file:cms-core.tgz'
YAML
if [ -n "${TANCRM_TEST_POSTGRES_URL:-}" ]; then
  node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
pkg.dependencies.pg = "8.23.1";
writeFileSync("package.json", JSON.stringify(pkg));
JS
fi
pnpm install --prefer-offline --ignore-scripts
pnpm peers check
node consumer.mjs
if [ -n "${TANCRM_TEST_POSTGRES_URL:-}" ]; then
  mkdir -p "$work/tests/host/scripts" "$work/tests/postgres" "$work/scripts"
  cp "$root/tests/host/scripts/postgres-workflows.mjs" "$work/tests/host/scripts/"
  cp "$root/tests/postgres/verify.mjs" "$work/tests/postgres/"
  cp "$root/scripts/consumer-api.mjs" "$root/scripts/consumer-native-bundles.mjs" "$root/scripts/consumer-identity.mjs" "$root/scripts/consumer-portability.mjs" "$root/scripts/consumer-store.mjs" "$root/scripts/consumer-workflows.mjs" "$work/scripts/"
  node "$work/tests/postgres/verify.mjs"
fi
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { CompanyDirectory, ContactDirectory } from "@tancrm/react";
assert.match(renderToString(createElement(ContactDirectory)), /Contact directory/);
assert.match(renderToString(createElement(CompanyDirectory)), /Companies/);
assert.match(readFileSync(new URL(import.meta.resolve("@tancrm/react/styles.css")), "utf8"), /\.tancrm/);
console.log("Retained React tarball passed.");
JS
echo RETAINED_TARBALL_VERIFICATION_COMPLETE
