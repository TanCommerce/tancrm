import assert from "node:assert/strict";
import test from "node:test";
import { validateReview, validateWorksheet } from "./check-parity-review.mjs";

const revision = "a".repeat(40);
const evidence = Object.fromEntries(
  ["workspace", "packed", "host", "hosted", "released"].map((stage) => [
    stage,
    ["evidence/" + stage],
  ]),
);
const accepted = () => ({
  decision: "accepted",
  reviewer: "independent-reviewer",
  date: "2026-12-22",
  sourceRevision: revision,
  configuration: "PostgreSQL 17",
  evidence: structuredClone(evidence),
  adverseResults: "No adverse results in the recorded configuration.",
  differences: "Documented in the evidence.",
});
const fixture = () => ({
  schemaVersion: 1,
  baseline: "jetpack-crm-6.8.7/0.3",
  candidate: {
    version: "0.1.0",
    sourceRevision: revision,
    artifacts: { tancrm: "b".repeat(64), "@tancrm/react": "c".repeat(64) },
  },
  outcomes: { H01: accepted(), A03: { ...accepted(), path: "native" } },
  release: { decision: "pending" },
});
const ids = ["H01", "A03"];

test("records candidate review without granting release or outcome acceptance", () => {
  const review = fixture();
  review.outcomes = { H01: { decision: "pending" }, A03: { decision: "pending" } };
  review.candidateReview = {
    decision: "approved",
    reviewer: "reviewer",
    date: "2026-12-23",
    sourceRevision: revision,
    scope: "Documented configurations",
    limitations: "Release evidence pending",
    outcomes: [...ids],
  };
  assert.deepEqual(validateReview(review, ids), []);
  assert.ok(validateReview(review, ids, { requireRelease: true }).length);
  review.candidateReview.sourceRevision = "b".repeat(40);
  assert.ok(validateReview(review, ids).some((error) => error.includes("Candidate review")));
  review.candidateReview.sourceRevision = revision;
  review.candidateReview.reviewedSourceRevision = "b".repeat(40);
  assert.ok(validateReview(review, ids).some((error) => error.includes("carry-forward")));
  review.candidateReview.equivalenceEvidence = "parity/candidates/comparison.md";
  assert.deepEqual(validateReview(review, ids), []);
  review.candidateReview.outcomes = ["H01", "H01"];
  assert.ok(validateReview(review, ids).some((error) => error.includes("Candidate review")));
});

test("pending review is valid and cannot pass the release gate", () => {
  const review = fixture();
  review.outcomes.H01 = { decision: "pending" };
  assert.deepEqual(validateReview(review, ids), []);
  assert.ok(validateReview(review, ids, { requireRelease: true }).length);
});

test("every outcome and evidence stage is required for acceptance", () => {
  const review = fixture();
  delete review.outcomes.H01;
  assert.ok(validateReview(review, ids).some((e) => e.includes("H01")));
  review.outcomes.H01 = accepted();
  review.outcomes.H01.evidence.released = [];
  assert.ok(validateReview(review, ids).some((e) => e.includes("released")));
});

test("direct compatibility requires service and version evidence", () => {
  const review = fixture();
  review.outcomes.A03.path = "direct";
  assert.ok(validateReview(review, ids).some((e) => e.includes("direct")));
  review.outcomes.A03.direct = { service: "Jetpack Forms", version: "fixture", evidence: "test" };
  assert.deepEqual(validateReview(review, ids), []);
});

test("release requires matching revisions, artifacts and all accepted outcomes", () => {
  const review = fixture();
  review.release = {
    decision: "accepted",
    reviewer: "release-reviewer",
    date: "2026-12-22",
    sourceRevision: revision,
    artifacts: { tancrm: "b".repeat(64), "@tancrm/react": "c".repeat(64) },
    evidence: "release/verification",
  };
  assert.deepEqual(validateReview(review, ids, { requireRelease: true }), []);
  review.outcomes.A03.sourceRevision = "d".repeat(40);
  assert.ok(
    validateReview(review, ids, { requireRelease: true }).some((e) => e.includes("revision")),
  );
  review.outcomes.A03 = { decision: "pending" };
  assert.ok(validateReview(review, ids).some((e) => e.includes("outcomes")));
});

test("direct evidence must identify the service for that bundled outcome", () => {
  const review = fixture();
  review.outcomes.A03.path = "direct";
  review.outcomes.A03.direct = { service: "MailPoet", version: "fixture", evidence: "test" };
  assert.ok(validateReview(review, ids).some((error) => error.includes("Jetpack Forms")));
});

test("the human worksheet must agree with the structured decisions", () => {
  const review = fixture();
  const worksheet =
    "| H01 | M01 · Host | independent-reviewer · 2026-12-22 | Accepted | evidence |\n" +
    "| A03 | M11 · Forms | independent-reviewer · 2026-12-22 | Accepted | evidence |";
  assert.deepEqual(validateWorksheet(worksheet, review.outcomes, ids), []);
  review.outcomes.H01 = { decision: "pending" };
  assert.ok(
    validateWorksheet(worksheet, review.outcomes, ids).some((error) => error.includes("H01")),
  );
});
