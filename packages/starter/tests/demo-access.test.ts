import assert from "node:assert/strict";
import test from "node:test";
import { demoGrant } from "../src/demo-access.ts";

void test("only local demo staff can read or write", () => {
  assert.equal(demoGrant(true, "admin-1", "read"), true);
  assert.equal(demoGrant(true, "editor-1", "write"), true);
  assert.equal(demoGrant(true, "customer-1", "read"), false);
  assert.equal(demoGrant(true, "admin-1", "other"), false);
  assert.equal(demoGrant(false, "admin-1", "read"), false);
  assert.equal(demoGrant(false, "editor-1", "write"), false);
});
