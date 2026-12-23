import assert from "node:assert/strict";
import test from "node:test";
import { validatePublishMetadata } from "./publish-selected-candidate.mjs";

test("requires public npm metadata and the matching repository for provenance", () => {
  const pkg = {
    private: false,
    repository: { type: "git", url: "git+https://github.com/TanCommerce/tancrm.git" },
    publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
  };
  assert.doesNotThrow(() => validatePublishMetadata(pkg));
  assert.throws(() => validatePublishMetadata({ ...pkg, private: true }));
  assert.throws(() =>
    validatePublishMetadata({ ...pkg, repository: { ...pkg.repository, url: "other" } }),
  );
  assert.throws(() => validatePublishMetadata({ ...pkg, publishConfig: { access: "restricted" } }));
});
