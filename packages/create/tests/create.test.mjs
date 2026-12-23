import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("scaffolds a standalone project and preserves existing files", () => {
  const temporary = mkdtempSync(join(tmpdir(), "tancrm-create-test-"));
  const cli = new URL("../dist/index.mjs", import.meta.url).pathname;
  try {
    const target = join(temporary, "app");
    execFileSync(process.execPath, [cli, target]);
    const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
    for (const [name, path] of [
      ["tancrm", "../../core/package.json"],
      ["@tancrm/react", "../../react/package.json"],
    ]) {
      const released = JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
      assert.equal(pkg.dependencies[name], released.version);
    }
    assert.ok(!JSON.stringify(pkg).includes("workspace:"));
    assert.match(readFileSync(join(target, "scripts/prepare-cms.mjs"), "utf8"), /41e86d5/);
    writeFileSync(join(target, "keep.txt"), "keep");
    assert.notEqual(spawnSync(process.execPath, [cli, target]).status, 0);
    assert.equal(readFileSync(join(target, "keep.txt"), "utf8"), "keep");
    assert.notEqual(spawnSync(process.execPath, [cli, "--unknown"]).status, 0);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
