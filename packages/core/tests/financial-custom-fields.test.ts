import { getStorage } from "@tanstack/cms-core/server";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { setupIncomingFixture } from "./fixtures/incoming.ts";
import {
  saveCustomFieldConfiguration,
  getCustomFieldValues,
  updateCustomFieldValues,
} from "../src/custom-fields.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { proposalCollection } from "../src/proposal-draft-model.ts";
import { invoiceCollection } from "../src/invoice-model.ts";
import { receiptCollection } from "../src/receipt-ledger-model.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const field = {
  key: "reference",
  label: "Reference",
  type: "text",
  visibility: "visible",
  state: "active",
  position: 0,
} as const;
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});

it("stores private financial metadata without changing owner snapshots", async () => {
  const storage = await getStorage();
  for (const [ownerType, collection] of [
    ["quote", proposalCollection.name],
    ["invoice", invoiceCollection.name],
    ["transaction", receiptCollection.name],
  ] as const) {
    const ownerId = crypto.randomUUID();
    const doc = { siteId: "financial", _revision: 3, revision: 3, amountMinor: 5000 };
    await storage.putDocument(
      { collection, id: ownerId, doc, updatedAt: new Date().toISOString() },
      index(ownerId),
    );
    await saveCustomFieldConfiguration("financial", "staff", {
      objectType: ownerType,
      revision: 0,
      fields: [field],
    });
    const input = {
      ownerType,
      ownerId,
      ownerRevision: 3,
      fields: [{ key: "reference", revision: 0, value: "private" }],
    };
    await expect(updateCustomFieldValues("other", "staff", input)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      updateCustomFieldValues("financial", "staff", { ...input, ownerRevision: 2 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await updateCustomFieldValues("financial", "staff", input)).toMatchObject({
      ownerRevision: 3,
      fields: [{ key: "reference", value: "private", revision: 1 }],
    });
    await expect(updateCustomFieldValues("financial", "staff", input)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect((await storage.getDocument(collection, ownerId))?.doc).toEqual(doc);
    await expect(getCustomFieldValues("other", { ownerType, ownerId })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  }
  await updateFeatureControls("financial", "staff", {
    key: "invbuilder",
    enabled: false,
    revision: 0,
  });
  const invoices = await storage.queryDocuments({
    collections: [invoiceCollection.name],
    limit: 1,
  });
  await expect(
    getCustomFieldValues("financial", { ownerType: "invoice", ownerId: invoices.items[0]!.id }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
