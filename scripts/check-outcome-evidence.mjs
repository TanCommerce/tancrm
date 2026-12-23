import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const mapPath = "parity/evidence/outcome-map.json";
const renderedPath = "parity/evidence/outcome-map.md";
const safeFile = (file, stage) =>
  typeof file === "string" &&
  (stage === "workspace"
    ? /^packages\/core\/tests\/[a-z0-9-]+\.test\.ts$/.test(file)
    : stage === "browser"
      ? /^tests\/browser\/[a-z0-9-]+\.spec\.ts$/.test(file)
      : /^scripts\/consumer(?:-[a-z0-9-]+)?\.mjs$/.test(file));
function testTitles(source) {
  return [...source.matchAll(/\b(?:it|test)\(\s*(["'`])([\s\S]*?)\1/g)].map((match) => match[2]);
}

/** Validate references and scope. This cannot establish equivalence or reviewer independence. */
export async function validateEvidenceMap(map, { ids, sourceRevision, read }) {
  const errors = [];
  if (
    map?.schemaVersion !== 1 ||
    map.sourceRevision !== sourceRevision ||
    !/^[a-f0-9]{40}$/.test(map.sourceRevision ?? "")
  ) {
    errors.push("Evidence map schema or candidate revision differs.");
  }
  const rows = map?.outcomes ?? {};
  for (const id of Object.keys(rows)) {
    if (!ids.includes(id)) {
      errors.push("Unexpected outcome " + id);
    }
  }
  for (const id of ids) {
    const row = rows[id];
    if (
      !row ||
      !Array.isArray(row.workspace) ||
      !row.workspace.length ||
      !Array.isArray(row.browser) ||
      !Array.isArray(row.packed)
    ) {
      errors.push(id + " requires workspace, browser and packed reference lists.");
      continue;
    }
    for (const stage of ["workspace", "browser", "packed"]) {
      for (const ref of row[stage]) {
        if (!safeFile(ref?.file, stage)) {
          errors.push(id + " has an invalid " + stage + " path.");
          continue;
        }
        let source;
        try {
          source = await read(ref.file);
        } catch {
          errors.push(id + " cannot read " + ref.file);
          continue;
        }
        if (stage === "packed") {
          if (typeof ref.marker !== "string" || !ref.marker || !source.includes(ref.marker)) {
            errors.push(id + " missing packed marker " + ref.marker);
          }
        } else if (
          typeof ref.case !== "string" ||
          !ref.case.trim() ||
          !testTitles(source).includes(ref.case)
        ) {
          errors.push(id + " missing test case " + ref.case);
        }
      }
    }
  }
  return errors;
}
export function renderEvidenceMap(map) {
  const link = (ref, label) => `[${label}](../../${ref.file})`;
  const format = (refs, stage) =>
    refs.length
      ? refs
          .map((ref) =>
            link(ref, stage === "packed" ? ref.marker : ref.case.replaceAll("|", "&#124;")),
          )
          .join("<br>")
      : "No mapped evidence";
  const rows = Object.entries(map.outcomes).flatMap(([id, row]) => [
    `## ${id}`,
    "",
    `- Workspace ${format(row.workspace, "workspace")}`,
    `- Host browser ${format(row.browser, "browser")}`,
    `- Packed consumer ${format(row.packed, "packed")}`,
    "",
  ]);
  return (
    [
      "# Outcome evidence map",
      "",
      `Product candidate [${map.sourceRevision}](https://github.com/TanCommerce/tancrm/commit/${map.sourceRevision}). See the [candidate verification](../candidates/0.1.0-verification-9.md) and [review worksheet](../reviews/0.1.0.md).`,
      "",
      "Each link identifies a relevant test or packed-consumer marker for a subcase. It does not establish the entire outcome. Browser tests exercise the built CMS host. Packed markers identify the operation or assertion to inspect in the consumer. The [hosted candidate check](https://github.com/TanCommerce/tancrm/actions/runs/51272251359) covers the selected candidate suite. The [native bundle consumer](../../scripts/consumer-native-bundles.mjs) exercises A03–A05. See [the retained-artifact verification](native-bundles.md).",
      "",
      "The [released archive verification](released-0.1.0.md) covers the packed consumer subcases. Independent decisions and accepted native paths are recorded in the review worksheet. Direct service compatibility requires separate named-version evidence. Live provider delivery and production deployment remain unverified. An unmapped browser case is an explicit evidence gap.",
      "",
      ...rows,
      "",
    ]
      .join("\n")
      .trimEnd() + "\n"
  );
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--write")) {
    throw new Error("Unknown argument.");
  }
  const map = JSON.parse(await readFile(mapPath, "utf8"));
  const review = JSON.parse(await readFile("parity/reviews/0.1.0.json", "utf8"));
  const baseline = await readFile("parity/jetpack-crm-6.8.7/0.3/inventory/core.md", "utf8");
  const ids = [...baseline.matchAll(/^\| ([A-Z]\d{2}) \|/gm)].map((match) => match[1]);
  if (ids.length !== 72 || new Set(ids).size !== 72) {
    throw new Error("Invalid baseline.");
  }
  const errors = await validateEvidenceMap(map, {
    ids,
    sourceRevision: review.candidate.sourceRevision,
    read: (file) => readFile(file, "utf8"),
  });
  if (errors.length) {
    throw new Error(errors.join("\n"));
  }
  const rendered = renderEvidenceMap(map);
  if (args.includes("--write")) {
    await writeFile(renderedPath, rendered);
  } else if ((await readFile(renderedPath, "utf8")) !== rendered) {
    throw new Error("Regenerate the evidence map with --write.");
  }
  console.log("Validated evidence references for " + ids.length + " outcomes.");
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
