import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyCandidate } from "./hosted-candidate.mjs";
import { fetchReleasedArchives } from "./verify-released-archives.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

export function validatePublishMetadata(pkg) {
  if (
    pkg.private !== false ||
    pkg.repository?.type !== "git" ||
    pkg.repository.url !== "git+https://github.com/TanCommerce/tancrm.git" ||
    pkg.publishConfig?.access !== "public" ||
    pkg.publishConfig?.registry !== "https://registry.npmjs.org/"
  ) {
    throw new Error("Archive lacks public npm publishing metadata.");
  }
}

export function checkSelectedCandidate(directory, review) {
  const manifest = verifyCandidate(directory, review.candidate.sourceRevision);
  if (
    manifest.schema !== 2 ||
    review.candidateReview?.decision !== "approved" ||
    review.candidateReview.sourceRevision !== manifest.sourceRevision ||
    manifest.packages.some(
      (entry) =>
        entry.version !== review.candidate.version ||
        entry.sha256 !== review.candidate.artifacts[entry.name],
    )
  ) {
    throw new Error("Candidate does not match the approved review record.");
  }
  for (const entry of manifest.packages) {
    const json = execFileSync(
      "tar",
      ["-xOzf", join(directory, entry.file), "package/package.json"],
      { encoding: "utf8" },
    );
    validatePublishMetadata(JSON.parse(json));
  }
  return manifest;
}

async function main() {
  const [directory, command, reviewFile = "parity/reviews/0.1.0.json"] = process.argv.slice(2);
  if (!directory || !["verify", "publish"].includes(command)) {
    throw new Error("Use <directory> <verify|publish> [review-file].");
  }
  const candidate = resolve(directory);
  const review = JSON.parse(readFileSync(resolve(root, reviewFile), "utf8"));
  const manifest = checkSelectedCandidate(candidate, review);
  if (command === "verify") {
    return;
  }
  await publishVerifiedCandidate(candidate, manifest);
}

export async function publishVerifiedCandidate(candidate, manifest) {
  if (
    process.env.GITHUB_ACTIONS !== "true" ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    process.env.GITHUB_WORKFLOW_REF !==
      "TanCommerce/tancrm/.github/workflows/publish.yml@refs/heads/main"
  ) {
    throw new Error("Publishing requires the main GitHub release workflow.");
  }
  for (const entry of manifest.packages) {
    const url =
      "https://registry.npmjs.org/" +
      encodeURIComponent(entry.name) +
      "/" +
      encodeURIComponent(entry.version);
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
    if (response.ok) {
      await fetchReleasedArchives({ schema: 2, packages: [entry] });
      console.log(entry.name + " already matches the selected archive.");
      continue;
    }
    if (response.status !== 404) {
      throw new Error("Registry lookup failed for " + entry.name + ".");
    }
    execFileSync(
      "npm",
      [
        "publish",
        join(candidate, entry.file),
        "--access",
        "public",
        "--provenance",
        "--ignore-scripts",
      ],
      {
        cwd: candidate,
        stdio: "inherit",
      },
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await main();
}
