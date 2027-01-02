import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { verifyCandidate } from "./hosted-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const registry = "https://registry.npmjs.org";
const hash = (algorithm, bytes, encoding) => createHash(algorithm).update(bytes).digest(encoding);

async function requestRegistry(url, label, fetcher, attempts, wait) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response;
    try {
      response = await fetcher(url, {
        redirect: "manual",
        headers: { "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      if (attempt === attempts) {
        throw error;
      }
      await wait();
      continue;
    }
    if (response.ok) {
      return response;
    }
    if (attempt === attempts || ![404, 408, 429, 500, 502, 503, 504].includes(response.status)) {
      throw new Error(label + " returned " + response.status + ".");
    }
    await wait();
  }
  throw new Error("Registry retry budget must be positive.");
}

export async function fetchReleasedArchives(
  manifest,
  fetcher = fetch,
  { attempts = 1, wait = () => delay(15_000) } = {},
) {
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
    const metadataUrl =
      registry + "/" + encodeURIComponent(entry.name) + "/" + encodeURIComponent(entry.version);
    const response = await requestRegistry(
      metadataUrl,
      "Registry metadata for " + entry.name,
      fetcher,
      attempts,
      wait,
    );
    const metadata = await response.json();
    if (metadata.name !== entry.name || metadata.version !== entry.version) {
      throw new Error("Registry package metadata does not match.");
    }
    const url = new URL(metadata.dist?.tarball);
    if (url.origin !== registry || url.username || url.password) {
      throw new Error("Registry tarball origin does not match.");
    }
    const archive = await requestRegistry(
      url.href,
      "Registry tarball for " + entry.name,
      fetcher,
      attempts,
      wait,
    );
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
  // Automatic releases use the candidate retained by successful main CI. Manual
  // releases additionally match the independent approval ledger.
  const ciRevision = reviewFile.startsWith("--ci-revision=")
    ? reviewFile.slice("--ci-revision=".length)
    : null;
  const review =
    ciRevision === null ? JSON.parse(readFileSync(resolve(root, reviewFile), "utf8")) : null;
  const manifest = verifyCandidate(
    resolve(candidateDir),
    ciRevision ?? review.candidate.sourceRevision,
  );
  if (
    manifest.schema !== 2 ||
    (review &&
      manifest.packages.some(
        (entry) =>
          entry.version !== review.candidate.version ||
          entry.sha256 !== review.candidate.artifacts[entry.name],
      ))
  ) {
    throw new Error("Candidate differs from the selected release evidence.");
  }
  if (readFileSync(join(resolve(cmsDir), "revision"), "utf8").trim() !== manifest.cmsRevision) {
    throw new Error("CMS revision differs from the candidate.");
  }
  const output = resolve(outputDir);
  if (existsSync(output)) {
    throw new Error("Output directory already exists.");
  }
  const archives = await fetchReleasedArchives(manifest, fetch, { attempts: 12 });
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
    const verifyHost = process.env.TANCRM_VERIFY_PUBLISHED_HOST === "1";
    if (verifyHost) {
      const pilot = join(root, "pilots/staging");
      const host = mkdtempSync(join(dirname(output), ".tancrm-published-host-"));
      try {
        const app = join(host, "app");
        execFileSync("sh", [join(pilot, "prepare.sh"), app, temporary, resolve(cmsDir)], {
          stdio: "inherit",
        });
        execFileSync("sh", [join(pilot, "rehearse.sh"), app], { stdio: "inherit" });
      } finally {
        rmSync(host, { recursive: true, force: true });
      }
    }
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
        "installation migration upgrade, replay and rollback in the PGlite consumer",
        ...(verifyHost
          ? [
              "authenticated React staff page and styles in a clean host",
              "staff read/write grants and cross-site isolation over HTTP",
              "PostgreSQL backup restore and contact readback in a separate database",
            ]
          : []),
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
