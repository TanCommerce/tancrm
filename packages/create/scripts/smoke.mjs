import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const temporary = mkdtempSync(join(tmpdir(), "tancrm-create-pack-"));
try {
  const archive = join(temporary, "create.tgz");
  execFileSync("pnpm", ["pack", "--out", archive], {
    cwd: new URL("../", import.meta.url),
    stdio: "pipe",
  });
  execFileSync("tar", ["-xzf", archive, "-C", temporary]);
  const target = join(temporary, "app");
  execFileSync(process.execPath, [join(temporary, "package/dist/index.mjs"), target]);
  const manifest = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
  assert.equal(manifest.name, "tancrm-starter");
  assert.ok(!JSON.stringify(manifest).includes("workspace:"));
  for (const path of [
    "src/cms.server.ts",
    "src/routes/contacts.tsx",
    "scripts/prepare-cms.mjs",
    "scripts/seed-demo.mjs",
  ]) {
    assert.ok(readFileSync(join(target, path), "utf8").length > 0);
  }
  console.log("Packed creator scaffold verified.");
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
