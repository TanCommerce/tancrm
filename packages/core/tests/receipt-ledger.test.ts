import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { issueInvoice } from "../src/invoices.ts";
import {
  recordReceipt,
  changeReceiptStatus,
  recordReversal,
  getInvoiceLedger,
} from "../src/receipt-ledger.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
async function setup() {
  const contact = await saveContact(
    { name: "Ledger client", email: crypto.randomUUID() + "@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const invoice = await issueInvoice("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: contact.id,
    pricing: {
      currency: "USD",
      lines: [{ label: "Design", kind: "item", quantity: "1", unitMinor: 10_000, taxBps: 0 }],
    },
  });
  const input = {
    invoiceId: invoice.id,
    source: "manual",
    externalId: crypto.randomUUID(),
    currency: "USD",
    amountMinor: 6000,
    feeMinor: 100,
    taxMinor: 0,
    discountMinor: 0,
    occurredAt: "2026-12-20T12:00:00.000Z",
    status: "pending",
  };
  return { contact, invoice, input };
}
it("deduplicates receipts, counts only settlement and reconciles partial reversals", async () => {
  const { invoice, input } = await setup();
  const [receipt, replay] = await Promise.all([
    recordReceipt("site-a", "staff", input),
    recordReceipt("site-a", "staff", input),
  ]);
  expect(replay).toEqual(receipt);
  expect((await getInvoiceLedger("site-a", invoice.id)).balance).toMatchObject({
    appliedMinor: 0,
    outstandingMinor: 10_000,
  });
  const settled = await changeReceiptStatus("site-a", "staff", {
    id: receipt.id,
    revision: receipt.revision,
    status: "settled",
  });
  expect(
    await changeReceiptStatus("site-a", "staff", {
      id: receipt.id,
      revision: receipt.revision,
      status: "settled",
    }),
  ).toEqual(settled);
  const reversal = {
    receiptId: receipt.id,
    source: "manual",
    externalId: crypto.randomUUID(),
    amountMinor: 2000,
    feeReturnedMinor: 25,
    taxReversedMinor: 0,
    discountReversedMinor: 0,
    occurredAt: input.occurredAt,
  };
  const [rev, again] = await Promise.all([
    recordReversal("site-a", "staff", reversal),
    recordReversal("site-a", "staff", reversal),
  ]);
  expect(again).toEqual(rev);
  expect((await getInvoiceLedger("site-a", invoice.id)).balance).toMatchObject({
    appliedMinor: 4000,
    reversedMinor: 2000,
    outstandingMinor: 6000,
    feeMinor: 75,
    netMinor: 3925,
  });
  await expect(
    recordReversal("site-a", "staff", {
      ...reversal,
      externalId: crypto.randomUUID(),
      amountMinor: 4001,
    }),
  ).rejects.toThrow();
});
it("rejects foreign, conflicting, invalid and mixed-currency records", async () => {
  const { invoice, input } = await setup();
  await expect(recordReceipt("site-b", "staff", input)).rejects.toThrow();
  await expect(recordReceipt("site-a", "staff", { ...input, currency: "EUR" })).rejects.toThrow();
  await expect(recordReceipt("site-a", "staff", { ...input, amountMinor: -1 })).rejects.toThrow();
  const receipt = await recordReceipt("site-a", "staff", input);
  await expect(recordReceipt("site-a", "staff", { ...input, amountMinor: 1 })).rejects.toThrow();
  await expect(
    changeReceiptStatus("site-b", "staff", { id: receipt.id, revision: 1, status: "settled" }),
  ).rejects.toThrow();
  await changeReceiptStatus("site-a", "staff", { id: receipt.id, revision: 1, status: "failed" });
  await expect(
    changeReceiptStatus("site-a", "staff", { id: receipt.id, revision: 2, status: "settled" }),
  ).rejects.toThrow();
  await expect(getInvoiceLedger("site-b", invoice.id)).rejects.toThrow();
  expect((await getInvoiceLedger("site-a", invoice.id)).balance.outstandingMinor).toBe(10_000);
});
it("requires both staff grants for ledger writes", async () => {
  const { input } = await setup();
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmRecordReceipt", input)).status).toBe(403);
  } finally {
    fixture.grants.add("write");
  }
});

it("retains fees after a full refund and prints separate currency statements", async () => {
  const { contact, invoice, input } = await setup();
  const receipt = await recordReceipt("site-a", "staff", { ...input, status: "settled" });
  await recordReversal("site-a", "staff", {
    receiptId: receipt.id,
    source: "manual",
    externalId: crypto.randomUUID(),
    amountMinor: 6000,
    feeReturnedMinor: 0,
    taxReversedMinor: 0,
    discountReversedMinor: 0,
    occurredAt: input.occurredAt,
  });
  expect((await getInvoiceLedger("site-a", invoice.id)).balance).toMatchObject({
    appliedMinor: 0,
    outstandingMinor: 10_000,
    netMinor: -100,
  });
  const { getContactStatement } = await import("../src/receipt-ledger.ts");
  expect((await getContactStatement("site-a", contact.id)).items[0]?.balance.netMinor).toBe(-100);
  await expect(getContactStatement("site-b", contact.id)).rejects.toThrow();
});
