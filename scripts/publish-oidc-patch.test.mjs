import assert from "node:assert/strict";
import test from "node:test";
import { compareVersionOnly } from "./publish-oidc-patch.mjs";

const metadata = {
  name: "tancrm",
  version: "0.1.1",
  private: false,
  repository: { type: "git", url: "git+https://github.com/TanCommerce/tancrm.git" },
  publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
};
const files = (pkg, code = "export {}") =>
  new Map([
    ["package/package.json", Buffer.from(JSON.stringify(pkg))],
    ["package/dist/index.mjs", Buffer.from(code)],
  ]);

test("permits only the approved version change", () => {
  const next = { ...metadata, version: "0.1.2" };
  assert.doesNotThrow(() => compareVersionOnly(files(metadata), files(next)));
  assert.throws(() => compareVersionOnly(files(metadata), files(next, "export const x = 1")));
  assert.throws(() => compareVersionOnly(files(metadata), files({ ...next, version: "0.1.3" })));
  assert.throws(() =>
    compareVersionOnly(files(metadata), files({ ...next, description: "changed" })),
  );
  const extra = files(next);
  extra.set("package/extra", Buffer.from("extra"));
  assert.throws(() => compareVersionOnly(files(metadata), extra));
});
