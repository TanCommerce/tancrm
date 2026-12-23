import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export function localOrigin(value) {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Use an HTTP loopback origin without credentials or a path.");
  }
  return url.origin;
}

async function main() {
  const origin = localOrigin(process.argv[2] ?? "http://127.0.0.1:5173");
  const ready = await fetch(origin + "/api/demo-ready", { redirect: "error" });
  if (!ready.ok || (await ready.json()).service !== "tancrm-local-demo") {
    throw new Error("Start the local TanCRM development server first.");
  }
  for (const contact of [
    { name: "Sam Example", email: "sam@example.test", status: "lead" },
    { name: "Jamie Sample", email: "jamie@example.test", status: "customer" },
    { name: "Alex Demo", email: "alex@example.test", status: "lead" },
  ]) {
    const response = await fetch(origin + "/api/cms/v1/ops/tancrmCreateContact", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(contact),
      redirect: "error",
    });
    if (response.status === 409) {
      const conflict = await response.json();
      if (conflict.error?.details?.reason === "EMAIL_IN_USE") {
        continue;
      }
    }
    if (!response.ok) {
      throw new Error("Demo contact creation failed with HTTP " + response.status);
    }
  }
  console.log("Demo contacts are ready.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
