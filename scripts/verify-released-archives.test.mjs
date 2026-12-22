import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { fetchReleasedArchives } from "./verify-released-archives.mjs";

const bytes = Buffer.from("synthetic archive");
const hash = (algorithm, encoding) => createHash(algorithm).update(bytes).digest(encoding);
const entry = {
  name: "tancrm",
  file: "tancrm.tgz",
  version: "0.1.0",
  sha256: hash("sha256", "hex"),
};
const manifest = { schema: 2, packages: [entry] };
const metadata = () => ({
  name: entry.name,
  version: entry.version,
  dist: {
    tarball: "https://registry.npmjs.org/tancrm/-/tancrm-0.1.0.tgz",
    integrity: "sha512-" + hash("sha512", "base64"),
  },
});
const registry =
  (meta, archive = bytes) =>
  async (url) =>
    String(url).endsWith(".tgz") ? new Response(archive) : Response.json(meta);

test("downloads only archives matching the selected candidate and registry integrity", async () => {
  const result = await fetchReleasedArchives(manifest, registry(metadata()));
  assert.deepEqual(result[0].bytes, bytes);
  await assert.rejects(
    fetchReleasedArchives(manifest, registry(metadata(), Buffer.from("tampered"))),
    /digest/,
  );
  const wrong = metadata();
  wrong.version = "0.2.0";
  await assert.rejects(fetchReleasedArchives(manifest, registry(wrong)), /metadata/);
  const foreign = metadata();
  foreign.dist.tarball = "https://example.test/archive.tgz";
  await assert.rejects(fetchReleasedArchives(manifest, registry(foreign)), /origin/);
  const corruptIntegrity = metadata();
  corruptIntegrity.dist.integrity = "sha512-invalid";
  await assert.rejects(fetchReleasedArchives(manifest, registry(corruptIntegrity)), /integrity/);
  await assert.rejects(
    fetchReleasedArchives({ ...manifest, schema: 1 }, registry(metadata())),
    /publishable/,
  );
  await assert.rejects(
    fetchReleasedArchives(manifest, async () => new Response(null, { status: 404 })),
    /404/,
  );
});
