#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cms=${1:?Provide the prepared CMS directory}
cms=$(CDPATH= cd -- "$cms" && pwd)
expected=41e86d5baadbfb75f15354a5ce45a790b9bb54e6
test "$(cat "$cms/revision")" = "$expected"
work=$(mktemp -d /tmp/tancrm-registry-XXXXXX)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/.tanstack-cms/archives"
for name in core api store-postgres ui-react; do
  tar -czf "$work/.tanstack-cms/archives/$name.tgz" -C "$cms" "$name"
done
cp "$root"/scripts/consumer*.mjs "$work/"
cat > "$work/package.json" <<'JSON'
{"private":true,"type":"module","packageManager":"pnpm@12.30.1"}
JSON
cat > "$work/pnpm-workspace.yaml" <<'YAML'
overrides:
  "@tanstack/cms-core": file:.tanstack-cms/archives/core.tgz
  "@tanstack/cms-api": file:.tanstack-cms/archives/api.tgz
  "@tanstack/cms-store-postgres": file:.tanstack-cms/archives/store-postgres.tgz
  "@tanstack/cms-ui-react": file:.tanstack-cms/archives/ui-react.tgz
YAML
cd "$work"
pnpm add @tanstack/cms-core@file:.tanstack-cms/archives/core.tgz tancrm@0.1.2 @tancrm/react@0.1.2 --ignore-scripts --registry=https://registry.npmjs.org
pnpm peers check
pnpm add @tanstack/cms-api@file:.tanstack-cms/archives/api.tgz @tanstack/cms-store-postgres@file:.tanstack-cms/archives/store-postgres.tgz @electric-sql/pglite@^0.6.1 react@19.3.1 react-dom@19.3.1 --ignore-scripts --registry=https://registry.npmjs.org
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
