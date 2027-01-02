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
const packages = ["core", "store-postgres", "api", "ui-react"];
const marker = join(destination, "revision");
const extending = existsSync(destination);

function prepareCoreArchive() {
  const directory = join(destination, "archives");
  const path = join(directory, "core.tgz");
  if (existsSync(path)) {
    return;
  }
  mkdirSync(directory, { recursive: true });
  const temporary = mkdtempSync(join(directory, "core-"));
  try {
    const archive = join(temporary, "core.tgz");
    execFileSync("pnpm", ["pack", "--ignore-scripts", "--out", archive], {
      cwd: join(destination, "core"),
      stdio: ["ignore", "pipe", "inherit"],
    });
    renameSync(archive, path);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (extending) {
  const matches = existsSync(marker) && readFileSync(marker, "utf8").trim() === revision;
  const missing = packages.filter(
    (name) => !existsSync(join(destination, name, "dist", "index.js")),
  );
  if (matches && missing.length === 0) {
    prepareCoreArchive();
    process.stdout.write("Pinned CMS is already prepared.\n");
    process.exit(0);
  }
  // Older builds contain just the three headless packages. Never overwrite an existing package.
  if (
    !matches ||
    missing.length !== 1 ||
    missing[0] !== "ui-react" ||
    existsSync(join(destination, "ui-react"))
  ) {
    throw new Error(
      "Existing .tanstack-cms is incomplete or uses another revision. Move it aside to prepare again.",
    );
  }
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
    "@tanstack/cms-ui-react...",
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
  if (extending) {
    renameSync(join(output, "ui-react"), join(destination, "ui-react"));
  } else {
    renameSync(output, destination);
  }
  prepareCoreArchive();
} finally {
  rmSync(work, { recursive: true, force: true });
}
