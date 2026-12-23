import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPackageReadmes } from "./check-package-readmes.mjs";
import { verifyCandidate } from "./hosted-candidate.mjs";
import { fetchReleasedArchives } from "./verify-released-archives.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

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

async function main() {
  const directory = resolve(process.argv[2] ?? "");
  if (!process.argv[2]) {
    throw new Error("Provide a candidate directory.");
  }
  checkPackageReadmes(directory);
  const manifest = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
  verifyCandidate(directory, manifest.sourceRevision);
  const review = JSON.parse(readFileSync(join(root, "parity/reviews/0.1.0.json"), "utf8"));
  const baseline = {
    schema: 2,
    packages: manifest.packages.map((entry) => ({
      ...entry,
      version: review.candidate.version,
      sha256: review.candidate.artifacts[entry.name],
    })),
  };
  const released = await fetchReleasedArchives(baseline);
  const temporary = mkdtempSync(join(tmpdir(), "tancrm-readme-compare-"));
  try {
    for (const entry of manifest.packages) {
      const previous = released.find((item) => item.name === entry.name);
      const parts = previous.version.split(".").map(Number);
      assert.equal(entry.version, [parts[0], parts[1], parts[2] + 1].join("."));
      const previousPath = join(temporary, entry.file);
      writeFileSync(previousPath, previous.bytes);
      const before = archiveFiles(previousPath);
      const after = archiveFiles(join(directory, entry.file));
      assert.ok(!before.has("package/README.md") && after.has("package/README.md"));
      after.delete("package/README.md");
      assert.deepEqual(
        [...after.keys()].sort((a, b) => a.localeCompare(b)),
        [...before.keys()].sort((a, b) => a.localeCompare(b)),
      );
      for (const [name, bytes] of before) {
        if (name === "package/package.json") {
          const oldPackage = JSON.parse(bytes);
          const newPackage = JSON.parse(after.get(name));
          assert.equal(newPackage.version, entry.version);
          newPackage.version = oldPackage.version;
          assert.deepEqual(newPackage, oldPackage);
        } else {
          assert.ok(bytes.equals(after.get(name)), "Changed package file " + name);
        }
      }
      console.log(entry.name + " differs from the public release only in version and README.");
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
