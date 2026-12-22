import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyCandidate } from "./hosted-candidate.mjs";
import { releaseMetadata } from "./prepare-release-packages.mjs";

test("prepares only versioned private packages without changing source metadata", () => {
  const pkg = { name: "tancrm", version: "0.1.0", private: true };
  assert.deepEqual(releaseMetadata(pkg, "tancrm"), { ...pkg, private: false });
  assert.equal(pkg.private, true);
  assert.throws(() => releaseMetadata({ ...pkg, version: "0.0.0" }, "tancrm"));
  assert.throws(() => releaseMetadata(pkg, "other"));
  assert.throws(() => releaseMetadata({ ...pkg, private: false }, "tancrm"));
});

test("candidate verification checks revision, archive identity and digest", () => {
  const directory = mkdtempSync(join(tmpdir(), "tancrm-manifest-"));
  try {
    const packages = [];
    for (const [name, file] of [
      ["tancrm", "tancrm.tgz"],
      ["@tancrm/react", "tancrm-react.tgz"],
    ]) {
      const staging = join(directory, "package");
      mkdirSync(staging);
      writeFileSync(
        join(staging, "package.json"),
        JSON.stringify({ name, version: "0.1.0", private: true }),
      );
      execFileSync("tar", ["-czf", join(directory, file), "-C", directory, "package"]);
      rmSync(staging, { recursive: true });
      const sha256 = createHash("sha256")
        .update(readFileSync(join(directory, file)))
        .digest("hex");
      packages.push({ name, file, version: "0.1.0", sha256 });
    }
    const revision = "a".repeat(40);
    const manifest = { schema: 1, sourceRevision: revision, cmsRevision: "b".repeat(40), packages };
    writeFileSync(join(directory, "manifest.json"), JSON.stringify(manifest));
    assert.equal(verifyCandidate(directory, revision).packages.length, 2);
    assert.throws(() => verifyCandidate(directory, "c".repeat(40)), /revision/);
    writeFileSync(join(directory, "tancrm.tgz"), "changed");
    assert.throws(() => verifyCandidate(directory, revision), /digest/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
