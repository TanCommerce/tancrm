import assert from "node:assert/strict";
import test from "node:test";
import { waitForMainCi } from "./wait-for-main-ci.mjs";

const sha = "a".repeat(40);
const run = (status, conclusion, details = {}) => ({
  head_sha: sha,
  head_branch: "main",
  event: "push",
  status,
  conclusion,
  ...details,
});

test("waits for a successful run on the exact main push", async () => {
  const calls = [];
  const results = [
    [run("in_progress", null)],
    [run("completed", "success", { head_sha: "b".repeat(40) })],
    [run("completed", "success")],
  ];
  await waitForMainCi(sha, {
    intervalMs: 1,
    pause: async () => {},
    fetcher: async (url) => {
      calls.push(new URL(url));
      return Response.json({ workflow_runs: results.shift() });
    },
  });
  assert.equal(calls.length, 3);
  assert.ok(calls.every((url) => url.searchParams.get("head_sha") === sha));
  assert.ok(calls.every((url) => url.searchParams.get("event") === "push"));
});

test("fails on a completed failed check and rejects invalid revisions", async () => {
  await assert.rejects(
    waitForMainCi(sha, {
      fetcher: async () => Response.json({ workflow_runs: [run("completed", "failure")] }),
    }),
    /did not pass/,
  );
  await assert.rejects(waitForMainCi("main"), /full Git commit SHA/);
});
