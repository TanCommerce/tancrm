import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyCandidate } from "./hosted-candidate.mjs";
import {
  publishVerifiedCandidate,
  validatePublishMetadata,
} from "./publish-selected-candidate.mjs";
import { fetchReleasedArchives } from "./verify-released-archives.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const baseline = JSON.parse(
  readFileSync(join(root, "parity/evidence/npm-readmes-0.1.1.json"), "utf8"),
);

function archiveFiles(path) {
  const names = execFileSync("tar", ["-tzf", path], { encoding: "utf8" }).trim().split("\n");
  const files = new Map();
  for (const name of names) {
    if (name.endsWith("/")) {
      continue;
    }
    if (!name.startsWith("package/") || files.has(name)) {
      throw new Error("Invalid archive member.");
    }
    files.set(name, execFileSync("tar", ["-xOzf", path, name]));
  }
  return files;
}

export function compareVersionOnly(before, after) {
  const compareKeys = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  assert.deepEqual([...after.keys()].sort(compareKeys), [...before.keys()].sort(compareKeys));
  assert.ok(before.has("package/package.json"));
  for (const [name, bytes] of before) {
    if (name === "package/package.json") {
      const previous = JSON.parse(bytes);
      const next = JSON.parse(after.get(name));
      assert.equal(previous.version, "0.1.1");
      assert.equal(next.version, "0.1.2");
      validatePublishMetadata(next);
      next.version = previous.version;
      assert.deepEqual(next, previous);
    } else {
      assert.ok(bytes.equals(after.get(name)), "Changed package file " + name);
    }
  }
}

async function main() {
  const [directory, command, revision] = process.argv.slice(2);
  if (!directory || !["verify", "publish"].includes(command) || !/^[a-f0-9]{40}$/.test(revision)) {
    throw new Error("Use <directory> verify|publish <source revision>.");
  }
  const candidate = resolve(directory);
  const manifest = verifyCandidate(candidate, revision);
  if (manifest.schema !== 2 || manifest.packages.some((entry) => entry.version !== "0.1.2")) {
    throw new Error("Expected the 0.1.2 public patch candidate.");
  }
  const released = await fetchReleasedArchives({ schema: 2, packages: baseline.packages });
  for (const entry of manifest.packages) {
    const previous = released.find((item) => item.name === entry.name);
    if (!previous || previous.version !== "0.1.1") {
      throw new Error("Missing baseline package.");
    }
    // Read the verified registry bytes without extracting files onto disk.
    const names = execFileSync("tar", ["-tzf", "-"], { input: previous.bytes, encoding: "utf8" });
    const before = new Map();
    for (const name of names.trim().split("\n")) {
      if (name.endsWith("/")) {
        continue;
      }
      if (!name.startsWith("package/") || before.has(name)) {
        throw new Error("Invalid archive member.");
      }
      before.set(name, execFileSync("tar", ["-xOzf", "-", name], { input: previous.bytes }));
    }
    compareVersionOnly(before, archiveFiles(join(candidate, entry.file)));
    console.log(entry.name + " matches the public 0.1.1 archive except for its version.");
  }
  if (command === "publish") {
    if (process.env.GITHUB_SHA !== revision) {
      throw new Error("Publishing requires the current main revision.");
    }
    await publishVerifiedCandidate(candidate, manifest);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await main();
}
