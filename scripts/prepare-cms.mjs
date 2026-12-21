import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const revision = "41e86d5baadbfb75f15354a5ce45a790b9bb54e6";
const destination = fileURLToPath(new URL("../.tanstack-cms", import.meta.url));
const packages = ["core", "store-postgres", "api"];
const marker = join(destination, "revision");
if (existsSync(destination)) {
  if (
    existsSync(marker) &&
    readFileSync(marker, "utf8").trim() === revision &&
    packages.every((name) => existsSync(join(destination, name, "dist", "index.js")))
  ) {
    process.stdout.write("Pinned CMS is already prepared.\n");
    process.exit(0);
  }
  throw new Error(
    "Existing .tanstack-cms is incomplete or uses another revision. Move it aside to prepare again.",
  );
}

const work = mkdtempSync(destination + "-build-");
const source = join(work, "cms");
const output = join(work, "packages");
function run(command, args, cwd = source) {
  execFileSync(command, args, { cwd, stdio: "inherit" });
}
try {
  mkdirSync(source);
  mkdirSync(output);
  run("git", ["init", "-q"]);
  run("git", ["fetch", "--depth=1", "https://github.com/TanStack/cms.git", revision]);
  run("git", ["checkout", "--detach", revision]);
  run("pnpm", [
    "--filter",
    "@tanstack/cms-api...",
    "--filter",
    "@tanstack/cms-store-postgres...",
    "install",
    "--frozen-lockfile",
  ]);
  for (const name of packages) {
    const cwd = join(source, "packages", name);
    const archive = join(work, name + ".tgz");
    run("pnpm", ["run", "build"], cwd);
    run("pnpm", ["pack", "--out", archive], cwd);
    mkdirSync(join(output, name));
    run("tar", ["-xzf", archive, "--strip-components=1", "-C", join(output, name)]);
  }
  writeFileSync(join(output, "revision"), revision + "\n");
  renameSync(output, destination);
} finally {
  rmSync(work, { recursive: true, force: true });
}
