import type { Locator } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { origin, signIn } from "./fixture.ts";

test("edits private fields on proposals, invoices and receipts", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  async function call(operation: string, data: object) {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + operation, {
      data,
      headers: { origin },
    });
    expect(response.status(), operation).toBe(200);
    return (
      (await response.json()) as {
        result: { id: string; revision: number; fields: Array<Record<string, unknown>> };
      }
    ).result;
  }
  const families = ["quote", "invoice", "transaction"] as const;
  for (const family of families) {
    const settings = await call("GetCustomFieldSettings", { objectType: family });
    await call("UpdateCustomFieldSettings", {
      objectType: family,
      revision: settings.revision,
      fields: [
        ...settings.fields,
        {
          key: "ref_" + token,
          label: "Reference " + token,
          type: "text",
          visibility: "visible",
          state: "active",
          position: settings.fields.length,
        },
      ],
    });
  }
  const contact = await call("CreateContact", {
    name: "Financial " + token,
    email: token + "@example.test",
    status: "lead",
  });
  const pricing = {
    currency: "USD",
    lines: [{ label: "Design", kind: "item", quantity: "1", unitMinor: 10_000, taxBps: 0 }],
  };
  const quote = await call("SaveProposalDraft", {
    key: crypto.randomUUID(),
    contactId: contact.id,
    title: "Quote " + token,
    content: "Work",
    pricing,
  });
  const invoice = await call("IssueInvoice", {
    key: crypto.randomUUID(),
    contactId: contact.id,
    pricing,
  });
  const receipt = await call("RecordReceipt", {
    invoiceId: invoice.id,
    source: "manual",
    externalId: token,
    currency: "USD",
    amountMinor: 1000,
    feeMinor: 0,
    taxMinor: 0,
    discountMinor: 0,
    occurredAt: new Date().toISOString(),
    status: "pending",
  });
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(token + "@example.test");
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Financial " + token) }).click();
  const proposals = page.getByRole("region", { name: "Contact proposals" });
  const invoices = page.getByRole("region", { name: "Contact invoices" });
  async function edit(region: Locator) {
    await region.getByRole("button", { name: "Custom fields" }).click();
    const panel = region.getByRole("region", { name: "Financial custom fields" });
    await panel.getByLabel("Reference " + token).fill("Private " + token);
    await panel.getByRole("button", { name: "Save custom fields" }).click();
    await expect(panel.getByText("Custom fields saved.", { exact: true })).toBeVisible();
  }
  await edit(proposals);
  await edit(invoices);
  await invoices.getByRole("button", { name: "Receipts" }).click();
  await edit(invoices.getByRole("region", { name: "Invoice receipts" }));
  for (const [ownerType, ownerId] of [
    ["quote", quote.id],
    ["invoice", invoice.id],
    ["transaction", receipt.id],
  ]) {
    const result = await call("GetCustomFieldValues", { ownerType, ownerId });
    expect(result.fields).toContainEqual(expect.objectContaining({ value: "Private " + token }));
  }
  await signIn(context, "reader");
  const deniedWrite = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmUpdateCustomFieldValues",
    {
      headers: { origin },
      data: {
        ownerType: "invoice",
        ownerId: invoice.id,
        ownerRevision: invoice.revision,
        fields: [{ key: "ref_" + token, revision: 1, value: "changed" }],
      },
    },
  );
  expect(deniedWrite.status()).toBe(403);
  await signIn(context, "submitter");
  const deniedRead = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmGetCustomFieldValues",
    {
      headers: { origin },
      data: { ownerType: "invoice", ownerId: invoice.id },
    },
  );
  expect(deniedRead.status()).toBe(403);
});
