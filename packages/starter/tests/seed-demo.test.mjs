import assert from "node:assert/strict";
import test from "node:test";
import { localOrigin } from "../scripts/seed-demo.mjs";

test("demo seeding accepts only local HTTP origins", () => {
  assert.equal(localOrigin("http://127.0.0.1:5173"), "http://127.0.0.1:5173");
  for (const url of [
    "https://localhost",
    "http://example.com",
    "http://localhost/path",
    "http://user@localhost",
  ]) {
    assert.throws(() => localOrigin(url));
  }
});
