import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { verifyDocs } from "./smoke-docs-deployment.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const repository = "TanCommerce/tancrm";

export function selectVerifiedRun(runs, revision) {
  return runs.find(
    (run) => run.headSha === revision && run.status === "completed" && run.conclusion === "success",
  );
}

function capture(command, args) {
  return execFileSync(command, args, { cwd: root, encoding: "utf8" }).trim();
}

async function deploy() {
  if (capture("git", ["status", "--porcelain"])) {
    throw new Error("Deploy from a clean checkout of main.");
  }
  const revision = capture("git", ["rev-parse", "HEAD"]);
  const main = () =>
    capture("gh", ["api", `repos/${repository}/git/ref/heads/main`, "--jq", ".object.sha"]);
  if (revision !== main()) {
    throw new Error("The checkout must match the current GitHub main revision.");
  }
  const runs = JSON.parse(
    capture("gh", [
      "run",
      "list",
      "--repo",
      repository,
      "--workflow",
      "ci.yml",
      "--branch",
      "main",
      "--event",
      "push",
      "--limit",
      "50",
      "--json",
      "databaseId,headSha,status,conclusion",
    ]),
  );
  const run = selectVerifiedRun(runs, revision);
  if (!run) {
    throw new Error("The current main revision has no successful CI run.");
  }
  const directory = mkdtempSync(join(tmpdir(), "tancrm-docs-deploy-"));
  try {
    execFileSync(
      "gh",
      [
        "run",
        "download",
        String(run.databaseId),
        "--repo",
        repository,
        "--name",
        `tancrm-docs-${revision}`,
        "--dir",
        join(directory, "dist"),
      ],
      { cwd: root, stdio: "inherit" },
    );
    copyFileSync(
      join(root, "docs-site/cloudflare.config.ts"),
      join(directory, "cloudflare.config.ts"),
    );
    writeFileSync(join(directory, "package.json"), '{"type":"module"}\n');
    const cloudflare = (args) =>
      execFileSync("cf", args, {
        cwd: directory,
        stdio: "inherit",
        env: { ...process.env, CF_SEND_TELEMETRY: "false" },
      });
    cloudflare(["deploy", "dist", "--dry-run"]);
    const config = JSON.parse(
      readFileSync(
        join(directory, ".cloudflare/output/v1/workers/default/worker.config.json"),
        "utf8",
      ),
    );
    if (config.name !== "tancrm-docs" || revision !== main()) {
      throw new Error("The deployment target or main revision changed.");
    }
    cloudflare(["deploy", "dist"]);
    await verifyDocs("https://tancrm-docs.gittech.workers.dev/", join(directory, "dist"), revision);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await deploy();
}
