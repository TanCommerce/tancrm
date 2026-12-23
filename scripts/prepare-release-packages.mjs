import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const packages = [
  ["packages/core/package.json", "tancrm"],
  ["packages/react/package.json", "@tancrm/react"],
];

export function releaseMetadata(pkg, name) {
  if (
    pkg.name !== name ||
    pkg.private !== true ||
    !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(pkg.version) ||
    pkg.version === "0.0.0"
  ) {
    throw new Error("Expected a versioned private package: " + name);
  }
  return { ...pkg, private: false };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== "--prepare" || process.argv.length !== 3) {
    throw new Error("Use --prepare in a temporary checkout after applying Changesets.");
  }
  const updates = packages.map(([file, name]) => {
    const path = resolve(root, file);
    return [path, releaseMetadata(JSON.parse(readFileSync(path, "utf8")), name)];
  });
  for (const [path, pkg] of updates) {
    writeFileSync(path, JSON.stringify(pkg, null, 2) + "\n");
  }
}
