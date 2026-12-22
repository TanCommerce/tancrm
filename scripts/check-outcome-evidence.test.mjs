import assert from "node:assert/strict";
import { test } from "node:test";
import { validateEvidenceMap } from "./check-outcome-evidence.mjs";

const sample = () => ({
  schemaVersion: 1,
  sourceRevision: "a".repeat(40),
  outcomes: {
    H01: {
      workspace: [{ file: "packages/core/tests/example.test.ts", case: "checks access" }],
      browser: [],
      packed: [{ file: "scripts/consumer.mjs", marker: "operation" }],
    },
  },
});
const options = {
  ids: ["H01"],
  sourceRevision: "a".repeat(40),
  read: async (file) =>
    file.startsWith("scripts/") ? "operation" : 'it("checks access", () => {})',
};
test("accepts traceable subcase evidence while retaining missing browser coverage", async () => {
  assert.deepEqual(await validateEvidenceMap(sample(), options), []);
});
test("rejects missing outcomes, stale revisions, unsafe paths and absent cases", async () => {
  const map = sample();
  map.sourceRevision = "b".repeat(40);
  delete map.outcomes.H01;
  map.outcomes.H02 = {
    workspace: [{ file: "../private", case: "absent" }],
    browser: [],
    packed: [],
  };
  const errors = await validateEvidenceMap(map, { ...options, read: async () => "" });
  assert.ok(errors.some((e) => e.includes("revision")));
  assert.ok(errors.some((e) => e.includes("H01")));
  assert.ok(errors.some((e) => e.includes("H02")));
});
test("rejects a marker that is absent from the packed consumer", async () => {
  const map = sample();
  map.outcomes.H01.packed[0].marker = "not-tested";
  assert.ok((await validateEvidenceMap(map, options)).some((e) => e.includes("not-tested")));
});

test("rejects empty test titles even when a source contains one", async () => {
  const map = sample();
  map.outcomes.H01.workspace[0].case = "";
  const errors = await validateEvidenceMap(map, {
    ...options,
    read: async (file) => (file.startsWith("scripts/") ? "operation" : 'it("", () => {})'),
  });
  assert.ok(errors.some((error) => error.includes("missing test case")));
});
