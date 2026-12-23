import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
const starter = join(root, "packages/starter");
const template = join(here, "template");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

rmSync(template, { recursive: true, force: true });
rmSync(join(here, "dist"), { recursive: true, force: true });
mkdirSync(join(template, "scripts"), { recursive: true });
mkdirSync(join(here, "dist"), { recursive: true });
for (const name of ["src", "tests", "vite.config.ts", "README.md"]) {
  cpSync(join(starter, name), join(template, name), {
    recursive: true,
    filter: (path) => !path.endsWith("routeTree.gen.ts") && !path.includes("/.tanstack/"),
  });
}
cpSync(join(starter, "scripts/seed-demo.mjs"), join(template, "scripts/seed-demo.mjs"));
cpSync(join(root, "scripts/prepare-cms.mjs"), join(template, "scripts/prepare-cms.mjs"));
cpSync(join(here, "src/index.mjs"), join(here, "dist/index.mjs"));
chmodSync(join(here, "dist/index.mjs"), 0o755);
const manifest = readJson(join(starter, "package.json"));
const workspace = readJson(join(root, "package.json"));
manifest.name = "tancrm-starter";
manifest.version = "0.0.0";
for (const name of ["tancrm", "@tancrm/react"]) {
  manifest.dependencies[name] = readJson(
    join(root, name === "tancrm" ? "packages/core/package.json" : "packages/react/package.json"),
  ).version;
}
manifest.packageManager = workspace.packageManager;
manifest.engines = workspace.engines;
writeJson(join(template, "package.json"), manifest);
writeJson(join(template, "tsconfig.json"), {
  compilerOptions: {
    target: "ES2023",
    module: "ESNext",
    moduleResolution: "Bundler",
    strict: true,
    jsx: "react-jsx",
    types: ["node", "vite/client"],
    skipLibCheck: true,
    noEmit: true,
    allowImportingTsExtensions: true,
  },
  include: ["src", "tests", "vite.config.ts"],
});
writeFileSync(
  join(template, "pnpm-workspace.yaml"),
  [
    "overrides:",
    '  "@tanstack/cms-core": file:.tanstack-cms/core',
    '  "@tanstack/cms-api": file:.tanstack-cms/api',
    '  "@tanstack/cms-store-postgres": file:.tanstack-cms/store-postgres',
    '  "@tanstack/cms-ui-react": file:.tanstack-cms/ui-react',
    '  "vite@*": npm:@voidzero-dev/vite-plus-core@8.4.4001',
    "",
  ].join("\n"),
);
writeFileSync(
  join(template, ".gitignore"),
  [
    "node_modules/",
    ".tanstack-cms/",
    ".tanstack/",
    ".data/",
    ".output/",
    ".nitro/",
    "dist/",
    "src/routeTree.gen.ts",
    ".env*",
    "",
  ].join("\n"),
);
writeFileSync(
  join(template, "README.md"),
  [
    "# TanCRM workspace",
    "",
    "Prepare the pinned CMS, install dependencies, and start the local server.",
    "",
    "```sh",
    "node scripts/prepare-cms.mjs",
    "pnpm install",
    "pnpm dev",
    "```",
    "",
    "In a second terminal run pnpm seed:demo to add synthetic contacts.",
    "Pass the printed origin if the server uses a different port.",
    "Open the loopback URL and follow the Contacts or Companies links.",
    "",
    "Development uses mock staff authentication. Never expose the dev server publicly.",
    "Production denies CRM access until you replace the adapter in src/cms.server.ts",
    "with authenticated host identities, current site grants and production storage.",
    "Configure HTTPS, trusted origins, backups and deployment before hosting.",
    "",
  ].join("\n"),
);
