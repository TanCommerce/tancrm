import { expect, test } from "@playwright/test";
import { origin, save, signIn } from "./fixture.ts";

test("previews and reopens a private proposal draft", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Proposal " + token, email);
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Proposal " + token) }).click();
  const section = page.getByRole("region", { name: "Contact proposals" });
  await section.getByRole("button", { name: "New proposal" }).press("Enter");
  await section.getByLabel("Proposal title").fill("Website " + token);
  await section.getByLabel("Proposal scope").fill("Design and delivery");
  await section.getByLabel("Label", { exact: true }).fill("Design");
  await section.getByLabel("Unit price in minor units").fill("10000");
  await section.getByLabel("Tax basis points", { exact: true }).fill("1000");
  await section.getByRole("button", { name: "Preview total" }).press("Enter");
  await expect(section.getByText("Total USD 11000 minor units")).toBeVisible();
  await section.getByRole("button", { name: "Save proposal draft" }).press("Enter");
  await expect(section.getByText("Website " + token)).toBeVisible();
  await section.getByRole("button", { name: "Edit proposal" }).press("Enter");
  await expect(section.getByLabel("Proposal scope")).toHaveValue("Design and delivery");
});

test("readers cannot change proposal drafts", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Proposal reader " + token, email);
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Proposal reader " + token) }).click();
  const section = page.getByRole("region", { name: "Contact proposals" });
  await expect(section).toBeVisible();
  await expect(section.getByRole("button", { name: "New proposal" })).toHaveCount(0);
});

test("issues a private proposal and queues its email", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Issue " + token, email);
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Issue " + token) }).click();
  const section = page.getByRole("region", { name: "Contact proposals" });
  await section.getByRole("button", { name: "New proposal" }).click();
  await section.getByLabel("Proposal title").fill("Scope " + token);
  await section.getByLabel("Proposal scope").fill("Work");
  await section.getByLabel("Label", { exact: true }).fill("Design");
  await section.getByLabel("Unit price in minor units").fill("1000");
  await section.getByRole("button", { name: "Save proposal draft" }).click();
  await section.getByRole("button", { name: "Issue and queue email" }).click();
  await expect(section.getByText(new RegExp("Scope " + token + " · issued · Q-"))).toBeVisible();
  await expect(section.getByRole("button", { name: "Edit proposal" })).toHaveCount(0);
});

test("issues a numbered private invoice from server-calculated pricing", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Invoice " + token, email);
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Invoice " + token) }).click();
  const section = page.getByRole("region", { name: "Contact invoices" });
  await section.getByRole("button", { name: "New invoice" }).click();
  await section.getByLabel("Label", { exact: true }).fill("Design");
  await section.getByLabel("Unit price in minor units").fill("10000");
  await section.getByLabel("Tax basis points", { exact: true }).fill("1000");
  await section.getByRole("button", { name: "Preview invoice total" }).click();
  await expect(section.getByText("Total USD 11000 minor units")).toBeVisible();
  await section.getByRole("button", { name: "Issue invoice" }).click();
  await expect(section.getByText(/I-\d+ · issued · USD 11000 minor units/)).toBeVisible();
});

test("downloads an issued private proposal PDF and prints an invoice", async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    window.print = () => {};
  });
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Documents " + token, email);
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Documents " + token) }).click();
  const proposals = page.getByRole("region", { name: "Contact proposals" });
  await proposals.getByRole("button", { name: "New proposal" }).click();
  await proposals.getByLabel("Proposal title").fill("Quote " + token);
  await proposals.getByLabel("Proposal scope").fill("<script>private</script>");
  await proposals.getByLabel("Label", { exact: true }).fill("Design");
  await proposals.getByLabel("Unit price in minor units").fill("1000");
  await proposals.getByRole("button", { name: "Save proposal draft" }).click();
  await expect(proposals.getByRole("button", { name: "Download proposal PDF" })).toHaveCount(0);
  await proposals.getByRole("button", { name: "Issue and queue email" }).click();
  const download = page.waitForEvent("download");
  await proposals.getByRole("button", { name: "Download proposal PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(/^Q-\d+\.pdf$/);
  const invoices = page.getByRole("region", { name: "Contact invoices" });
  await invoices.getByRole("button", { name: "New invoice" }).click();
  await invoices.getByLabel("Label", { exact: true }).fill("<b>Private</b>");
  await invoices.getByLabel("Unit price in minor units").fill("1000");
  await invoices.getByRole("button", { name: "Issue invoice" }).click();
  const popup = page.waitForEvent("popup");
  await invoices.getByRole("button", { name: "Print invoice" }).click();
  const print = await popup;
  await expect(print.getByText("<b>Private</b>", { exact: false })).toBeVisible();
  await expect(print.locator("b")).toHaveCount(0);
  await print.close();
});

test("records a receipt and views the private statement", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Ledger " + token, email);
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Ledger " + token) }).click();
  const invoices = page.getByRole("region", { name: "Contact invoices" });
  await invoices.getByRole("button", { name: "New invoice" }).click();
  await invoices.getByLabel("Label", { exact: true }).fill("Design");
  await invoices.getByLabel("Unit price in minor units").fill("10000");
  await invoices.getByRole("button", { name: "Issue invoice" }).click();
  await invoices.getByRole("button", { name: "Receipts" }).click();
  const receipts = page.getByRole("region", { name: "Invoice receipts" });
  await receipts.getByRole("button", { name: "Record receipt" }).click();
  await receipts.getByLabel("External reference").fill("receipt-" + token);
  await receipts.getByLabel("Amount in minor units").fill("4000");
  await receipts.getByRole("button", { name: "Save receipt" }).click();
  await receipts.getByRole("button", { name: "Mark settled" }).click();
  await expect(receipts.getByText(/Outstanding USD 6000 minor units/)).toBeVisible();
  await invoices.getByRole("button", { name: "View statement" }).click();
  await expect(invoices.getByRole("button", { name: "Print statement" })).toBeVisible();
});

test("issues one linked invoice after the client accepts a proposal", async ({ page, context }) => {
  await signIn(context, "writer");
  async function op(name: string, data: unknown) {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, {
      data,
      headers: { origin },
    });
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  }
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  const contact = await op("CreateContact", { name: "Linked " + token, email, status: "lead" });
  const draft = await op("SaveProposalDraft", {
    key: crypto.randomUUID(),
    contactId: contact.id,
    title: "Scope",
    content: "Work",
    pricing: {
      currency: "USD",
      lines: [{ label: "Design", kind: "item", quantity: "1", unitMinor: 1000, taxBps: 0 }],
    },
  });
  const issued = await op("IssueProposal", { id: draft.id, revision: draft.revision });
  const grant = await op("CreatePortalGrant", {
    contactId: contact.id,
    principalRef: "portal:client-test",
  });
  await context.addCookies([
    {
      url: origin,
      name: "portal_session",
      value: process.env.TANCRM_TEST_SESSION + "." + grant.id,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  const accepted = await context.request.post(origin + "/api/client-portal", {
    data: { action: "accept-proposal", id: issued.id, revision: issued.revision },
    headers: { origin },
  });
  expect(accepted.status()).toBe(200);
  await op("RevokePortalGrant", { id: grant.id });
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Linked " + token) }).click();
  const proposals = page.getByRole("region", { name: "Contact proposals" });
  await proposals.getByRole("button", { name: "Issue linked invoice" }).click();
  await expect(proposals.getByRole("status")).toHaveText(/Invoice I-\d+ issued/);
  const invoices = await op("ListInvoices", { contactId: contact.id });
  expect(invoices.items).toHaveLength(1);
  expect(invoices.items[0]).toMatchObject({ proposalId: issued.id, total: { totalMinor: 1000 } });
  await page.reload();
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Linked " + token) }).click();
  await proposals.getByRole("button", { name: "Issue linked invoice" }).click();
  await expect(proposals.getByRole("status")).toHaveText(/Invoice I-\d+ issued/);
  expect((await op("ListInvoices", { contactId: contact.id })).items).toHaveLength(1);
  await signIn(context, "reader");
  await page.reload();
  await search.fill(email);
  await search.press("Enter");
  await page.getByRole("button", { name: new RegExp("Linked " + token) }).click();
  await expect(proposals.getByRole("button", { name: "Issue linked invoice" })).toHaveCount(0);
});
