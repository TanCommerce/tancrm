import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

async function listFiles(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(directory, path)));
    } else if (entry.isFile()) {
      files.push(path);
    } else {
      throw new Error(`Unsupported build entry ${path}`);
    }
  }
  return files.sort((a, b) => a.localeCompare(b, "en"));
}

export async function verifyDocs(base, directory, revision, options = {}) {
  if (!/^[a-f0-9]{40}$/.test(revision)) {
    throw new Error("Expected a full Git revision.");
  }
  const origin = new URL(base);
  if (
    origin.protocol !== "https:" ||
    origin.pathname !== "/" ||
    origin.username ||
    origin.password
  ) {
    throw new Error("Expected an HTTPS site root.");
  }
  const files = await listFiles(directory);
  if (!files.includes("index.html")) {
    throw new Error("The build has no index.html.");
  }
  const fetcher = options.fetcher ?? fetch;
  const attempts = options.attempts ?? 6;
  for (const file of files) {
    const expected = await readFile(join(directory, file));
    const path = file === "index.html" ? "" : file.split("/").map(encodeURIComponent).join("/");
    const url = new URL(path, origin);
    url.searchParams.set("verify", revision);
    let verified = false;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const response = await fetcher(url, {
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        });
        if (response.ok && expected.equals(Buffer.from(await response.arrayBuffer()))) {
          verified = true;
          break;
        }
      } catch {
        // Retry transient network and deployment propagation failures.
      }
      if (attempt + 1 < attempts) {
        await delay(options.delayMs ?? 3000);
      }
    }
    if (!verified) {
      throw new Error(`Live asset differs from the verified build or is unavailable: ${file}`);
    }
    console.log(`Verified ${file}`);
  }
  return files.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [base, directory, revision] = process.argv.slice(2);
  if (!base || !directory || !revision) {
    throw new Error("Provide the site URL, build directory and Git revision.");
  }
  console.log(`Verified ${await verifyDocs(base, directory, revision)} deployed files.`);
}
