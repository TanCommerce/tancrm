import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyCandidate } from "./hosted-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const registry = "https://registry.npmjs.org";
const hash = (algorithm, bytes, encoding) => createHash(algorithm).update(bytes).digest(encoding);

export async function fetchReleasedArchives(manifest, fetcher = fetch) {
  if (manifest.schema !== 2) {
    throw new Error("A publishable candidate is required.");
  }
  const archives = [];
  for (const entry of manifest.packages) {
    if (
      !["tancrm", "@tancrm/react"].includes(entry.name) ||
      !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(entry.version) ||
      !/^[a-f0-9]{64}$/.test(entry.sha256)
    ) {
      throw new Error("Invalid candidate package metadata.");
    }
    const options = () => ({ redirect: "error", signal: AbortSignal.timeout(30_000) });
    const metadataUrl =
      registry + "/" + encodeURIComponent(entry.name) + "/" + encodeURIComponent(entry.version);
    const response = await fetcher(metadataUrl, options());
    if (!response.ok) {
      throw new Error("Registry metadata for " + entry.name + " returned " + response.status + ".");
    }
    const metadata = await response.json();
    if (metadata.name !== entry.name || metadata.version !== entry.version) {
      throw new Error("Registry package metadata does not match.");
    }
    const url = new URL(metadata.dist?.tarball);
    if (url.origin !== registry || url.username || url.password) {
      throw new Error("Registry tarball origin does not match.");
    }
    const archive = await fetcher(url.href, options());
    if (!archive.ok) {
      throw new Error("Registry tarball returned " + archive.status + ".");
    }
    const bytes = Buffer.from(await archive.arrayBuffer());
    if (hash("sha256", bytes, "hex") !== entry.sha256) {
      throw new Error("Released archive digest does not match the candidate.");
    }
    const integrity = "sha512-" + hash("sha512", bytes, "base64");
    if (!metadata.dist.integrity?.split(/\s+/).includes(integrity)) {
      throw new Error("Registry integrity does not match the archive.");
    }
    archives.push({ ...entry, url: url.href, integrity, bytes });
  }
  return archives;
}

async function main() {
  const [candidateDir, outputDir, cmsDir, reviewFile = "parity/reviews/0.1.0.json"] =
    process.argv.slice(2);
  if (
    !candidateDir ||
    !outputDir ||
    !cmsDir ||
    process.argv.length > 6 ||
    !process.env.TANCRM_TEST_POSTGRES_URL
  ) {
    throw new Error("Provide candidate, output and CMS directories and TANCRM_TEST_POSTGRES_URL.");
  }
  const review = JSON.parse(readFileSync(resolve(root, reviewFile), "utf8"));
  const manifest = verifyCandidate(resolve(candidateDir), review.candidate.sourceRevision);
  if (
    manifest.schema !== 2 ||
    manifest.packages.some(
      (entry) =>
        entry.version !== review.candidate.version ||
        entry.sha256 !== review.candidate.artifacts[entry.name],
    )
  ) {
    throw new Error("Candidate differs from the selected review ledger.");
  }
  if (readFileSync(join(resolve(cmsDir), "revision"), "utf8").trim() !== manifest.cmsRevision) {
    throw new Error("CMS revision differs from the candidate.");
  }
  const output = resolve(outputDir);
  if (existsSync(output)) {
    throw new Error("Output directory already exists.");
  }
  const archives = await fetchReleasedArchives(manifest);
  const temporary = mkdtempSync(join(dirname(output), ".tancrm-release-"));
  try {
    for (const archive of archives) {
      writeFileSync(join(temporary, archive.file), archive.bytes);
    }
    writeFileSync(join(temporary, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    verifyCandidate(temporary, manifest.sourceRevision);
    execFileSync(
      "sh",
      [join(root, "scripts/verify-retained-candidate.sh"), temporary, resolve(cmsDir)],
      { stdio: "inherit" },
    );
    const evidence = {
      verifiedAt: new Date().toISOString(),
      sourceRevision: manifest.sourceRevision,
      cmsRevision: manifest.cmsRevision,
      packages: archives.map(({ bytes: _bytes, ...entry }) => entry),
      verification: [
        "registry archive hashes and integrity",
        "PGlite clean consumer",
        "PostgreSQL clean consumer",
        "React consumer",
      ],
    };
    writeFileSync(
      join(temporary, "release-evidence.json"),
      JSON.stringify(evidence, null, 2) + "\n",
    );
    renameSync(temporary, output);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await main();
}
