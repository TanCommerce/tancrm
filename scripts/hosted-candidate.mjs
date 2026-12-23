import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const artifacts = [
  { file: "tancrm.tgz", directory: "packages/core", name: "tancrm" },
  { file: "tancrm-react.tgz", directory: "packages/react", name: "@tancrm/react" },
];

const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

export function verifyCandidate(directory, revision) {
  const manifest = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
  if (
    ![1, 2].includes(manifest.schema) ||
    manifest.sourceRevision !== revision ||
    !/^[a-f0-9]{40}$/.test(revision)
  ) {
    throw new Error("Candidate source revision does not match.");
  }
  if (!/^[a-f0-9]{40}$/.test(manifest.cmsRevision)) {
    throw new Error("Invalid CMS revision.");
  }
  if (!Array.isArray(manifest.packages) || manifest.packages.length !== artifacts.length) {
    throw new Error("Candidate package list does not match.");
  }
  for (const artifact of artifacts) {
    const entry = manifest.packages.find((item) => item.name === artifact.name);
    if (
      !entry ||
      entry.file !== artifact.file ||
      !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(entry.version)
    ) {
      throw new Error("Candidate package metadata does not match.");
    }
    const path = join(directory, artifact.file);
    if (digest(path) !== entry.sha256) {
      throw new Error("Candidate package digest does not match.");
    }
    const pkg = JSON.parse(
      execFileSync("tar", ["-xOzf", path, "package/package.json"], { encoding: "utf8" }),
    );
    if (
      pkg.name !== entry.name ||
      pkg.version !== entry.version ||
      pkg.private !== (manifest.schema === 1)
    ) {
      throw new Error("Candidate archive metadata does not match.");
    }
  }
  return manifest;
}

function packCandidate(directory) {
  if (existsSync(directory)) {
    throw new Error("Candidate directory already exists.");
  }
  mkdirSync(directory, { recursive: true });
  const sourceRevision = git("rev-parse", "HEAD");
  const cmsRevision = readFileSync(join(root, ".tanstack-cms/revision"), "utf8").trim();
  const packages = artifacts.map((artifact) => {
    const path = join(directory, artifact.file);
    execFileSync("pnpm", ["pack", "--out", path], {
      cwd: join(root, artifact.directory),
      stdio: "inherit",
    });
    const pkg = JSON.parse(readFileSync(join(root, artifact.directory, "package.json"), "utf8"));
    return { name: artifact.name, file: artifact.file, version: pkg.version, sha256: digest(path) };
  });
  writeFileSync(
    join(directory, "manifest.json"),
    JSON.stringify(
      {
        schema: 2,
        sourceRevision,
        sourceTree: git("rev-parse", "HEAD^{tree}"),
        cmsRevision,
        packages,
      },
      null,
      2,
    ) + "\n",
  );
  verifyCandidate(directory, sourceRevision);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, directory, revision] = process.argv.slice(2);
  if (!directory) {
    throw new Error("Provide a candidate directory.");
  }
  if (command === "pack") {
    packCandidate(resolve(directory));
  } else if (command === "verify" && revision) {
    verifyCandidate(resolve(directory), revision);
  } else {
    throw new Error("Use pack <directory> or verify <directory> <revision>.");
  }
}
