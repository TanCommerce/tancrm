import assert from "node:assert/strict";
import test from "node:test";
import { selectVerifiedRun } from "./deploy-docs.mjs";

test("only accepts a successful run for the exact revision", () => {
  const runs = [
    { headSha: "other", status: "completed", conclusion: "success" },
    { headSha: "main", status: "in_progress", conclusion: "" },
    { headSha: "main", status: "completed", conclusion: "failure" },
    { headSha: "main", status: "completed", conclusion: "success", databaseId: 42 },
  ];
  assert.equal(selectVerifiedRun(runs, "main")?.databaseId, 42);
  assert.equal(selectVerifiedRun(runs.slice(0, 3), "main"), undefined);
});
