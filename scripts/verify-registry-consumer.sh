#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cms=${1:?Provide the prepared CMS directory}
cms=$(CDPATH= cd -- "$cms" && pwd)
expected=41e86d5baadbfb75f15354a5ce45a790b9bb54e6
test "$(cat "$cms/revision")" = "$expected"
work=$(mktemp -d /tmp/tancrm-registry-XXXXXX)
trap 'rm -rf "$work"' EXIT
for name in core api store-postgres; do
  tar -czf "$work/cms-$name.tgz" -C "$cms" "$name"
done
cp "$root"/scripts/consumer*.mjs "$work/"
cat > "$work/package.json" <<'JSON'
{"private":true,"type":"module","packageManager":"pnpm@12.29.0","dependencies":{"tancrm":"0.1.0","@tancrm/react":"0.1.0","@tanstack/cms-core":"file:cms-core.tgz","@tanstack/cms-api":"file:cms-api.tgz","@tanstack/cms-store-postgres":"file:cms-store-postgres.tgz","@electric-sql/pglite":"^0.6.1","react":"19.3.1","react-dom":"19.3.1"}}
JSON
cat > "$work/pnpm-workspace.yaml" <<'YAML'
overrides:
  "@tanstack/cms-core": "file:cms-core.tgz"
YAML
cd "$work"
pnpm install --ignore-scripts --registry=https://registry.npmjs.org
pnpm peers check
node consumer.mjs
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { ContactDirectory, CompanyDirectory } from "@tancrm/react";
assert.match(renderToString(createElement(ContactDirectory)), /Contact directory/);
assert.match(renderToString(createElement(CompanyDirectory)), /Companies/);
assert.match(readFileSync(new URL(import.meta.resolve("@tancrm/react/styles.css")), "utf8"), /\.tancrm/);
console.log("Public registry React consumer passed.");
JS
