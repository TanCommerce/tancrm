import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { setupIncomingFixture } from "./fixtures/incoming.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { listCsvSources } from "../src/csv-import.ts";
import { listProposalDrafts } from "../src/proposal-drafts.ts";
import { listProposalTemplates } from "../src/proposal-templates.ts";
import { listInvoices } from "../src/invoices.ts";
import { getInvoiceLedger } from "../src/receipt-ledger.ts";
import { listWorkTasks } from "../src/work-tasks.ts";
import { getProposalPdf } from "../src/private-documents.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("blocks each disabled workflow independently", async () => {
  const site = "feature-gates";
  const id = crypto.randomUUID();
  const keys = [
    "csvimporterlite",
    "cal",
    "quotebuilder",
    "invbuilder",
    "pdfinv",
    "transactions",
  ] as const;
  let revision = 0;
  for (const key of keys) {
    const result = await updateFeatureControls(site, "staff", { key, enabled: false, revision });
    revision = result.revision;
  }
  const calls = [
    () => listCsvSources(site),
    () => listWorkTasks(site, { from: "2026-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z" }),
    () => listProposalDrafts(site, id),
    () => listProposalTemplates(site),
    () => listInvoices(site, id),
    () => getInvoiceLedger(site, id),
    () => getProposalPdf(site, id, { enabled: true }),
  ];
  for (const call of calls) {
    await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
  }
  expect(await listCsvSources("another-site")).toEqual([]);
  const restored = await updateFeatureControls(site, "staff", {
    key: "quotebuilder",
    enabled: true,
    revision,
  });
  expect(await listProposalTemplates(site)).toMatchObject({ items: [] });
  await expect(listCsvSources(site)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(getProposalPdf(site, id, { enabled: true })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  const invoices = await updateFeatureControls(site, "staff", {
    key: "invbuilder",
    enabled: true,
    revision: restored.revision,
  });
  await expect(getInvoiceLedger(site, id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(invoices.revision).toBeGreaterThan(restored.revision);
});
