import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const [mode, archive] = process.argv.slice(2);
assert.ok(
  (mode === "--published" && !archive) || (mode === "--archive" && archive),
  "Use --published or --archive <tarball>.",
);
const root = resolve(import.meta.dirname, "../../..");
const manifest = (file) => JSON.parse(readFileSync(file, "utf8"));
const creator = manifest(join(root, "packages/create/package.json"));
const temporary = mkdtempSync(join(tmpdir(), "tancrm-public-starter-"));
const target = join(temporary, "staff-workspace");
const run = (command, args, options = {}) =>
  execFileSync(command, args, { cwd: temporary, stdio: "inherit", ...options });
let app;
let appClosed;
try {
  const env = {
    ...process.env,
    npm_config_registry: "https://registry.npmjs.org/",
    npm_config_cache: join(temporary, "npm-cache"),
  };
  if (mode === "--published") {
    run("npm", ["create", "--yes", "@tancrm@" + creator.version, "staff-workspace"], { env });
  } else {
    run(
      "npm",
      ["exec", "--yes", "--package", resolve(archive), "--", "create-tancrm", "staff-workspace"],
      { env },
    );
  }
  const generated = manifest(join(target, "package.json"));
  assert.equal(generated.name, "tancrm-starter");
  assert.match(readFileSync(join(target, ".gitignore"), "utf8"), /\.env\*/);
  for (const [name, path] of [
    ["tancrm", "packages/core/package.json"],
    ["@tancrm/react", "packages/react/package.json"],
  ]) {
    assert.equal(generated.dependencies[name], manifest(join(root, path)).version);
  }

  if (process.env.TANCRM_SMOKE_PREPARED_CMS) {
    cpSync(resolve(process.env.TANCRM_SMOKE_PREPARED_CMS), join(target, ".tanstack-cms"), {
      recursive: true,
    });
  }
  run(process.execPath, ["scripts/prepare-cms.mjs"], { cwd: target });
  run("pnpm", ["install"], { cwd: target, env });
  run("pnpm", ["peers", "check"], { cwd: target, env });
  const socket = createServer();
  const port = await new Promise((resolvePort, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const address = socket.address();
      socket.close((error) => (error ? reject(error) : resolvePort(address.port)));
    });
  });
  const origin = "http://127.0.0.1:" + port;
  app = spawn("pnpm", ["dev", "--port", String(port), "--strictPort"], {
    cwd: target,
    detached: true,
    stdio: "inherit",
  });
  appClosed = new Promise((done) => {
    app.once("close", done);
    app.once("error", done);
  });
  let ready = false;
  for (let attempt = 0; attempt < 90 && app.exitCode === null && app.pid; attempt++) {
    try {
      const response = await fetch(origin + "/api/demo-ready", {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok && (await response.json()).service === "tancrm-local-demo") {
        ready = true;
        break;
      }
    } catch {
      // Vite is still starting.
    }
    await wait(1000);
  }
  assert.ok(ready, "Generated staff workspace did not start.");
  const contacts = await fetch(origin + "/staff/contacts", { signal: AbortSignal.timeout(30_000) });
  assert.equal(contacts.status, 200);
  assert.match(await contacts.text(), /aria-label="Contact directory"/);
  run(process.execPath, ["scripts/seed-demo.mjs", origin], { cwd: target });
  const search = await fetch(origin + "/api/cms/v1/ops/tancrmSearchContacts", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ query: "sam@example.test" }),
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(search.status, 200);
  assert.equal((await search.json()).result.items[0]?.email, "sam@example.test");
  console.log("Generated staff workspace rendered Contacts and read back a synthetic contact.");
} finally {
  if (app?.pid && app.exitCode === null) {
    process.kill(-app.pid, "SIGTERM");
    await appClosed;
  }
  rmSync(temporary, { recursive: true, force: true });
}
