import { readFile, access } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const stages = ["workspace", "packed", "host", "hosted", "released"];
const bundled = new Map([
  ["A03", "Jetpack Forms"],
  ["A04", "MailPoet"],
  ["A05", "GiveWP"],
  ...["W01", "W02", "W03", "W04", "W05", "W06"].map((id) => [id, "WooCommerce"]),
]);
const packages = ["tancrm", "@tancrm/react"];
const text = (value) => typeof value === "string" && value.trim().length > 0;
const revision = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const sha256 = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const date = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const references = (value) => Array.isArray(value) && value.length > 0 && value.every(text);

/** Check decision completeness. Reviewers remain responsible for evidence accuracy and independence. */
export function validateReview(review, ids, { requireRelease = false } = {}) {
  const errors = [];
  const fail = (message) => errors.push(message);
  if (!review || typeof review !== "object") {
    return ["Invalid review document."];
  }
  if (review.schemaVersion !== 1 || review.baseline !== "jetpack-crm-6.8.7/0.3") {
    fail("Invalid review schema or baseline.");
  }
  const candidate = review.candidate;
  if (!text(candidate?.version) || !revision(candidate?.sourceRevision)) {
    fail("Candidate version and source revision are required.");
  }
  for (const name of packages) {
    if (!sha256(candidate?.artifacts?.[name])) {
      fail("Invalid candidate artifact " + name + ".");
    }
  }
  const reviewRecord = review.candidateReview;
  if (reviewRecord !== undefined) {
    if (
      reviewRecord.decision !== "approved" ||
      !text(reviewRecord.reviewer) ||
      !date(reviewRecord.date) ||
      reviewRecord.sourceRevision !== candidate?.sourceRevision ||
      !text(reviewRecord.scope) ||
      !text(reviewRecord.limitations) ||
      !Array.isArray(reviewRecord.outcomes) ||
      reviewRecord.outcomes.length !== ids.length ||
      new Set(reviewRecord.outcomes).size !== ids.length ||
      ids.some((id) => !reviewRecord.outcomes.includes(id))
    ) {
      fail(
        "Candidate review must identify the reviewer, scope, limitations and all candidate outcomes.",
      );
    }
    if (
      (reviewRecord.reviewedSourceRevision !== undefined ||
        reviewRecord.equivalenceEvidence !== undefined) &&
      (!revision(reviewRecord.reviewedSourceRevision) || !text(reviewRecord.equivalenceEvidence))
    ) {
      fail(
        "Candidate review carry-forward requires the reviewed revision and equivalence evidence.",
      );
    }
  }
  const outcomes = review.outcomes;
  if (!outcomes || typeof outcomes !== "object" || Array.isArray(outcomes)) {
    return [...errors, "Invalid outcomes."];
  }
  const expected = new Set(ids);
  for (const id of Object.keys(outcomes)) {
    if (!expected.has(id)) {
      fail("Unexpected outcome " + id + ".");
    }
  }
  for (const id of ids) {
    const row = outcomes[id];
    if (!row || !["pending", "accepted", "rejected"].includes(row.decision)) {
      fail("Missing or invalid decision for " + id + ".");
      continue;
    }
    if (row.decision === "pending") {
      continue;
    }
    if (
      !text(row.reviewer) ||
      !date(row.date) ||
      !text(row.configuration) ||
      !text(row.adverseResults) ||
      !text(row.differences)
    ) {
      fail(id + " requires reviewer, date, configuration, adverse results and differences.");
    }
    if (!revision(row.sourceRevision) || row.sourceRevision !== candidate?.sourceRevision) {
      fail(id + " source revision must match the candidate revision.");
    }
    if (row.decision === "accepted") {
      for (const stage of stages) {
        if (!references(row.evidence?.[stage])) {
          fail(id + " requires " + stage + " evidence.");
        }
      }
      if (bundled.has(id)) {
        if (!["native", "direct"].includes(row.path)) {
          fail(id + " requires a native or direct path.");
        }
        if (
          row.path === "direct" &&
          (row.direct?.service !== bundled.get(id) ||
            !text(row.direct?.version) ||
            !text(row.direct?.evidence))
        ) {
          fail(id + " direct compatibility requires " + bundled.get(id) + " version and evidence.");
        }
      }
    }
  }
  const release = review.release;
  if (!release || !["pending", "accepted", "rejected"].includes(release.decision)) {
    fail("Invalid release decision.");
  }
  if (release?.decision === "accepted") {
    if (ids.some((id) => outcomes[id]?.decision !== "accepted")) {
      fail("Release requires all outcomes to be accepted.");
    }
    if (!text(release.reviewer) || !date(release.date) || !text(release.evidence)) {
      fail("Release requires an independent reviewer, date and evidence.");
    }
    if (!revision(release.sourceRevision) || release.sourceRevision !== candidate?.sourceRevision) {
      fail("Release revision must match the candidate revision.");
    }
    for (const name of packages) {
      if (
        !sha256(release.artifacts?.[name]) ||
        release.artifacts[name] !== candidate?.artifacts?.[name]
      ) {
        fail("Release artifact must match candidate: " + name + ".");
      }
    }
  }
  if (requireRelease && release?.decision !== "accepted") {
    fail("Independent release approval is pending or rejected.");
  }
  return errors;
}

/** Keep the human worksheet and the structured decision ledger in sync. */
export function validateWorksheet(markdown, outcomes, ids) {
  const errors = [];
  const rows = new Map();
  for (const line of markdown.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    if (!/^[A-Z]\d{2}$/.test(cells[1] ?? "")) {
      continue;
    }
    const [, id, , reviewer, decision] = cells;
    if (rows.has(id)) {
      errors.push("Duplicate worksheet outcome " + id + ".");
    }
    rows.set(id, { reviewer, decision: decision?.toLowerCase() });
  }
  for (const id of rows.keys()) {
    if (!ids.includes(id)) {
      errors.push("Unexpected worksheet outcome " + id + ".");
    }
  }
  for (const id of ids) {
    const row = rows.get(id);
    const record = outcomes?.[id];
    if (!row || !record || row.decision !== record.decision) {
      errors.push("Worksheet decision differs for " + id + ".");
      continue;
    }
    if (record.decision !== "pending" && row.reviewer !== record.reviewer + " · " + record.date) {
      errors.push("Worksheet reviewer or date differs for " + id + ".");
    }
  }
  return errors;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--require-release")) {
    throw new Error("Unknown argument.");
  }
  const baseline = await readFile("parity/jetpack-crm-6.8.7/0.3/inventory/core.md", "utf8");
  const ids = [...baseline.matchAll(/^\| ([A-Z]\d{2}) \|/gm)].map((match) => match[1]);
  if (ids.length !== 72 || new Set(ids).size !== ids.length) {
    throw new Error("Invalid baseline outcome IDs.");
  }
  const review = JSON.parse(await readFile("parity/reviews/0.1.0.json", "utf8"));
  const errors = validateReview(review, ids, {
    requireRelease: args.includes("--require-release"),
  });
  const worksheet = await readFile("parity/reviews/0.1.0.md", "utf8");
  errors.push(...validateWorksheet(worksheet, review.outcomes, ids));
  // Local evidence references must exist within the repository. Remote evidence needs human review.
  const refs = [];
  for (const row of Object.values(review.outcomes ?? {})) {
    if (row.decision === "accepted") {
      for (const stage of stages) {
        if (Array.isArray(row.evidence?.[stage])) {
          refs.push(...row.evidence[stage]);
        }
      }
      if (row.path === "direct" && text(row.direct?.evidence)) {
        refs.push(row.direct.evidence);
      }
    }
  }
  if (review.release?.decision === "accepted" && text(review.release.evidence)) {
    refs.push(review.release.evidence);
  }
  const root = resolve(".");
  for (const ref of refs.filter(text)) {
    if (ref.startsWith("https://")) {
      continue;
    }
    const file = resolve(root, ref.split("#")[0]);
    if (!file.startsWith(root + sep)) {
      errors.push("Invalid evidence path: " + ref);
      continue;
    }
    try {
      await access(file);
    } catch {
      errors.push("Missing evidence: " + ref);
    }
  }
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log(
      "Validated " +
        ids.length +
        " parity decisions" +
        (args.includes("--require-release") ? " and release gate." : "."),
    );
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
