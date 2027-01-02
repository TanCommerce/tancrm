import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [destination] = process.argv.slice(2);
if (!destination || process.argv.length !== 3) {
  throw new Error("Pass an existing directory for the public creator archive.");
}

const creator = resolve(import.meta.dirname, "..");
const output = resolve(destination);
execFileSync(process.execPath, [join(import.meta.dirname, "build-template.mjs")], {
  stdio: "inherit",
});
const temporary = mkdtempSync(join(tmpdir(), "tancrm-create-release-"));
try {
  for (const path of ["dist", "template", "README.md"]) {
    cpSync(join(creator, path), join(temporary, path), { recursive: true });
  }
  const manifest = JSON.parse(readFileSync(join(creator, "package.json"), "utf8"));
  delete manifest.private;
  delete manifest.scripts;
  writeFileSync(join(temporary, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  execFileSync("npm", ["pack", "--ignore-scripts", "--pack-destination", output], {
    cwd: temporary,
    stdio: "inherit",
  });
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
