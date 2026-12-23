import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyCandidate } from "./hosted-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const directories = { tancrm: "packages/core", "@tancrm/react": "packages/react" };

export function checkPackageReadmes(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
  verifyCandidate(directory, manifest.sourceRevision);
  for (const entry of manifest.packages) {
    const expected = readFileSync(join(root, directories[entry.name], "README.md"));
    const actual = execFileSync("tar", ["-xOzf", join(directory, entry.file), "package/README.md"]);
    if (!actual.equals(expected)) {
      throw new Error("Archive README differs for " + entry.name + ".");
    }
    const text = actual.toString("utf8");
    if (!text.includes("## Install") || !text.includes("pnpm add ")) {
      throw new Error("Missing installation guidance for " + entry.name + ".");
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) {
    throw new Error("Provide a candidate directory.");
  }
  checkPackageReadmes(resolve(process.argv[2]));
  console.log("Both package READMEs match the source files.");
}
