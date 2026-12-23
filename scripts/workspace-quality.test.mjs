import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "tancrm-quality-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "scripts"));
  for (const name of ["verify-links.mjs", "scan-dangling-dts.mjs"]) {
    copyFileSync(join(import.meta.dirname, name), join(root, "scripts", name));
  }
  return {
    root,
    run: (name) => spawnSync(process.execPath, [join(root, "scripts", name)], { encoding: "utf8" }),
  };
}

test("documentation check rejects missing files and heading anchors", (t) => {
  const { root, run } = fixture(t);
  writeFileSync(join(root, "README.md"), "# Guide\n\n[Here](#guide)\n");
  assert.equal(run("verify-links.mjs").status, 0);
  writeFileSync(join(root, "README.md"), "[Missing](missing.md)\n[Anchor](#absent)\n");
  const result = run("verify-links.mjs");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Not found/);
  assert.match(result.stderr, /Missing heading anchor/);
});

test("declaration check requires builds and rejects dangling imports", (t) => {
  const { root, run } = fixture(t);
  assert.equal(run("scan-dangling-dts.mjs").status, 1);
  const dist = join(root, "packages", "core", "dist");
  mkdirSync(dist, { recursive: true });
  const react = join(root, "packages", "react", "dist");
  mkdirSync(react, { recursive: true });
  writeFileSync(join(react, "index.d.mts"), "export type Screen = string;\n");
  writeFileSync(join(dist, "index.d.mts"), 'export type { Item } from "./item.mjs";\n');
  const broken = run("scan-dangling-dts.mjs");
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /item\.mjs/);
  writeFileSync(join(dist, "item.d.mts"), "export type Item = string;\n");
  assert.equal(run("scan-dangling-dts.mjs").status, 0);
});
