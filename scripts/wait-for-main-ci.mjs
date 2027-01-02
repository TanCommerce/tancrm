import { setTimeout as delay } from "node:timers/promises";

const repository = "TanCommerce/tancrm";

export async function waitForMainCi(sha, options = {}) {
  if (!/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error("Expected a full Git commit SHA.");
  }
  const fetcher = options.fetcher ?? fetch;
  const headers = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    ...(options.token ? { authorization: "Bearer " + options.token } : null),
  };
  const pause = options.pause ?? ((milliseconds) => delay(milliseconds));
  const timeoutMs = options.timeoutMs ?? 15 * 60_000;
  const intervalMs = options.intervalMs ?? 20_000;
  const deadline = Date.now() + timeoutMs;
  const url = new URL(`https://api.github.com/repos/${repository}/actions/workflows/ci.yml/runs`);
  url.searchParams.set("head_sha", sha);
  url.searchParams.set("branch", "main");
  url.searchParams.set("event", "push");
  url.searchParams.set("per_page", "10");

  while (Date.now() < deadline) {
    const response = await fetcher(url, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`GitHub CI lookup returned HTTP ${response.status}.`);
    }
    const data = await response.json();
    const runs = (data.workflow_runs ?? []).filter(
      (run) => run.head_sha === sha && run.head_branch === "main" && run.event === "push",
    );
    if (runs.some((run) => run.status === "completed" && run.conclusion === "success")) {
      console.log(`TanCRM checks passed for ${sha}.`);
      return;
    }
    if (runs.length > 0 && runs.every((run) => run.status === "completed")) {
      throw new Error(`TanCRM checks did not pass for ${sha}.`);
    }
    await pause(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
  }
  throw new Error(`Timed out waiting for TanCRM checks on ${sha}.`);
}

const requestedSha = process.argv[2] ?? process.env.WORKERS_CI_COMMIT_SHA;
if (requestedSha) {
  await waitForMainCi(requestedSha, { token: process.env.GH_TOKEN });
}
