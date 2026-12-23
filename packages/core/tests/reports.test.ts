import { getStorage } from "@tanstack/cms-core/server";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { deleteContact } from "../src/contact-deletion.ts";
import { issueInvoice } from "../src/invoices.ts";
import { recordReceipt, recordReversal } from "../src/receipt-ledger.ts";
import { getGrowthReport, getContactValueReport } from "../src/reports.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
async function person(site: string) {
  return saveContact(
    { name: "Report client", email: crypto.randomUUID() + "@example.test" },
    "staff",
    undefined,
    site,
  );
}
it("counts the active site cohort by valid creation dates", async () => {
  const contact = await person("report-a");
  await person("report-b");
  const deleted = await person("report-a");
  await deleteContact("report-a", "staff", { id: deleted.id, revision: deleted.revision });
  const storage = await getStorage();
  const id = crypto.randomUUID();
  await storage.putDocument(
    {
      collection: "tancrm_contact",
      id,
      doc: { siteId: "report-a", name: "Undated", email: "", status: "lead", _revision: 1 },
      updatedAt: new Date().toISOString(),
    },
    {
      published: false,
      locale: "en",
      slug: null,
      title: id,
      publishAt: null,
      unpublishAt: null,
      deletedAt: null,
    },
  );
  const start = new Date().toISOString().slice(0, 10);
  const end = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const report = await getGrowthReport("report-a", { start, end });
  expect(report).toMatchObject({ total: 1, undated: 1, buckets: [{ date: start, count: 1 }] });
  expect(contact.id).toBeTruthy();
  await expect(getGrowthReport("report-a", { start: end, end: start })).rejects.toThrow();
});
it("reconciles settled receipts and reversals without mixing currencies or sites", async () => {
  const contact = await person("value-a");
  for (const currency of ["USD", "EUR"]) {
    const invoice = await issueInvoice("value-a", "staff", {
      key: crypto.randomUUID(),
      contactId: contact.id,
      pricing: {
        currency,
        lines: [{ label: "Work", kind: "item", quantity: "1", unitMinor: 10_000, taxBps: 0 }],
      },
    });
    const receipt = await recordReceipt("value-a", "staff", {
      invoiceId: invoice.id,
      source: "manual",
      externalId: crypto.randomUUID(),
      currency,
      amountMinor: 6000,
      feeMinor: 100,
      taxMinor: 0,
      discountMinor: 0,
      occurredAt: "2026-12-20T00:00:00.000Z",
      status: "settled",
    });
    await recordReversal("value-a", "staff", {
      receiptId: receipt.id,
      source: "manual",
      externalId: crypto.randomUUID(),
      amountMinor: 2000,
      feeReturnedMinor: 0,
      taxReversedMinor: 0,
      discountReversedMinor: 0,
      occurredAt: "2026-12-20T00:00:00.000Z",
    });
    await recordReceipt("value-a", "staff", {
      invoiceId: invoice.id,
      source: "manual",
      externalId: crypto.randomUUID(),
      currency,
      amountMinor: 500,
      feeMinor: 0,
      taxMinor: 0,
      discountMinor: 0,
      occurredAt: "2026-12-20T00:00:00.000Z",
      status: "failed",
    });
  }
  const result = await getContactValueReport("value-a");
  expect(result.items).toHaveLength(2);
  expect(result.items).toEqual(
    expect.arrayContaining(
      ["USD", "EUR"].map((currency) =>
        expect.objectContaining({
          contactId: contact.id,
          currency,
          appliedMinor: 4000,
          reversedMinor: 2000,
          feeMinor: 100,
          netMinor: 3900,
        }),
      ),
    ),
  );
  expect((await getContactValueReport("value-b")).items).toEqual([]);
});
