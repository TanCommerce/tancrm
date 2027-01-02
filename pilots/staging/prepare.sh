#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
case "${1:-}" in /*) project=$1 ;; *) echo "Supply an absolute path to a new pilot directory." >&2; exit 1 ;; esac
archive_dir=${2:-}
cms_dir=${3:-"$root/.tanstack-cms"}
mkdir "$project"
if [ -n "$archive_dir" ]; then
  cp "$archive_dir/tancrm.tgz" "$archive_dir/tancrm-react.tgz" "$project/"
else
  node "$root/scripts/prepare-cms.mjs"
fi
cp -R "$root/packages/starter/src" "$project/src"
cp "$root/packages/starter/vite.config.ts" "$project/"
for template in "$root/pilots/staging/"*.ts.template; do
  name=$(basename "$template" .template)
  cp "$template" "$project/src/$name"
done
mkdir "$project/cms"
for package in api core store-postgres ui-react; do
  tar -czf "$project/cms/$package.tgz" -C "$cms_dir" "$package"
done
node --input-type=module - "$root" "$project" "$archive_dir" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const [root, project, archiveDir] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(root + "/packages/starter/package.json", "utf8"));
manifest.name = "tancrm-staging-pilot";
manifest.packageManager = "pnpm@12.30.1";
manifest.scripts = { build: "vp build", start: "node .output/server/index.mjs" };
delete manifest.dependencies["@electric-sql/pglite"];
Object.assign(manifest.dependencies, {
  tancrm: archiveDir ? "file:tancrm.tgz" : "0.1.3",
  "@tancrm/react": archiveDir ? "file:tancrm-react.tgz" : "0.1.3",
  pg: "8.23.1",
});
const overrides = {};
for (const name of ["api", "core", "store-postgres", "ui-react"]) {
  const dependency = "@tanstack/cms-" + name;
  const archive = "file:cms/" + name + ".tgz";
  manifest.dependencies[dependency] = archive;
  overrides[dependency] = archive;
}
writeFileSync(project + "/package.json", JSON.stringify(manifest, null, 2) + "\n");
writeFileSync(project + "/pnpm-workspace.yaml", "overrides:\n" + Object.entries(overrides).map(([name, value]) => `  '${name}': '${value}'\n`).join(""));
JS
cd "$project"
pnpm install
pnpm run build
