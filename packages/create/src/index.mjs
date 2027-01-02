#!/usr/bin/env node
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

const usage = "Usage: create-tancrm <directory>\n";
const [directory, ...extra] = process.argv.slice(2);
if (directory === "--help" || directory === "-h") {
  process.stdout.write(usage);
} else if (!directory?.trim() || directory.startsWith("-") || extra.length) {
  process.stderr.write(usage);
  process.exitCode = 1;
} else {
  try {
    const target = resolve(directory);
    const existing = lstatSync(target, { throwIfNoEntry: false });
    if (existing && (!existing.isDirectory() || readdirSync(target).length)) {
      throw new Error("Choose a new or empty directory. The destination already contains data.");
    }
    const parent = dirname(target);
    mkdirSync(parent, { recursive: true });
    const staging = mkdtempSync(join(parent, ".tancrm-"));
    try {
      cpSync(resolve(import.meta.dirname, "../template"), staging, { recursive: true });
      renameSync(join(staging, "gitignore"), join(staging, ".gitignore"));
      if (existing) {
        rmdirSync(target);
      }
      renameSync(staging, target);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
    process.stdout.write(
      "Created " +
        target +
        "\n\nNext, run\n  cd " +
        JSON.stringify(directory) +
        "\n  node scripts/prepare-cms.mjs\n  pnpm install\n  pnpm dev\n",
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
