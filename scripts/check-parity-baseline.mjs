import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

const root = resolve("parity/jetpack-crm-6.8.7/0.3");
const manifest = await readFile(resolve(root, "inventory/baseline-0.3.sha256"), "utf8");
const entries = manifest.trimEnd().split("\n");
for (const entry of entries) {
  const match = /^([a-f0-9]{64}) {2}(.+)$/.exec(entry);
  if (!match) {
    throw new Error("Invalid parity baseline manifest entry");
  }
  const [, expected, name] = match;
  const file = resolve(root, name);
  if (!file.startsWith(root + sep)) {
    throw new Error("Invalid parity baseline path");
  }
  const actual = createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
  if (actual !== expected) {
    throw new Error(`Parity baseline changed: ${name}`);
  }
}
console.log(`Verified ${entries.length} files in the approved Jetpack CRM 6.8.7 baseline.`);
