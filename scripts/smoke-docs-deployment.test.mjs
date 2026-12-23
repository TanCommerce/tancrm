import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyDocs } from "./smoke-docs-deployment.mjs";

test("checks every deployed file and retries transient failures", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tancrm-docs-test-"));
  try {
    await mkdir(join(directory, "assets"));
    await writeFile(join(directory, "index.html"), "homepage");
    await writeFile(join(directory, "assets/app.js"), "script");
    const calls = [];
    const fetcher = async (url) => {
      calls.push(url.href);
      if (calls.length === 1) {
        return new Response("pending", { status: 404 });
      }
      return new Response(url.pathname === "/" ? "homepage" : "script");
    };
    const revision = "a".repeat(40);
    assert.equal(
      await verifyDocs("https://example.com/", directory, revision, {
        fetcher,
        delayMs: 0,
      }),
      2,
    );
    assert.equal(calls.length, 3);
    assert.ok(calls.every((url) => url.includes(`verify=${revision}`)));
    await assert.rejects(
      verifyDocs("https://example.com/", directory, revision, {
        fetcher: async () => new Response("wrong"),
        attempts: 1,
      }),
      /differs from the verified build/,
    );
    await assert.rejects(verifyDocs("http://example.com/", directory, revision), /HTTPS/);
    await assert.rejects(verifyDocs("https://example.com/", directory, "main"), /revision/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
