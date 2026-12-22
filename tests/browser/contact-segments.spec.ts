import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("previews and saves a dynamic contact segment", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  await save(context, "Segment " + token, token + "@example.test");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Contact segments" }).press("Enter");
  const section = page.getByRole("region", { name: "Contact segments" });
  await section.getByLabel("Segment name").fill("Segment " + token);
  await section.getByLabel("Field").selectOption("name");
  await section.getByLabel("Operator").selectOption("contains");
  await section.getByLabel("Value").fill(token);
  await section.getByRole("button", { name: "Preview segment" }).press("Enter");
  await expect(section.getByText("1 matching contacts")).toBeVisible();
  await expect(section.getByText(new RegExp("Segment " + token + " ·"))).toBeVisible();
  await section.getByRole("button", { name: "Save segment" }).press("Enter");
  await expect(section.getByText("Segment saved.")).toBeVisible();
  await section.getByRole("button", { name: "Back to contacts" }).press("Enter");
  await page.getByRole("button", { name: "Contact segments" }).press("Enter");
  await section.getByLabel("Saved segment").selectOption({ label: "Segment " + token });
  await expect(section.getByLabel("Value")).toHaveValue(token);
  await section.getByRole("button", { name: "Preview saved segment" }).press("Enter");
  await expect(section.getByText(/Saved revision 1 evaluated at/)).toBeVisible();
  await section.getByRole("button", { name: "Preview segment" }).press("Enter");
  await expect(section.getByText("1 matching contacts")).toBeVisible();
});

test("readers can preview but cannot save segments", async ({ page, context }) => {
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Contact segments" }).press("Enter");
  const section = page.getByRole("region", { name: "Contact segments" });
  await expect(section.getByRole("button", { name: "Preview segment" })).toBeVisible();
  await expect(section.getByRole("button", { name: "Save segment" })).toHaveCount(0);
  await signIn(context, "submitter");
  await section.getByRole("button", { name: "Preview segment" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(section).toHaveCount(0);
});

test("previews and saves a verified store customer count", async ({ page, context }) => {
  await signIn(context, "writer");
  const { origin } = await import("./fixture.ts");
  const op = async (name: string, data: object) => {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, {
      headers: { origin },
      data,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  };
  const controls = await op("GetFeatureControls", {});
  await op("UpdateFeatureControls", {
    key: "woo-sync",
    enabled: true,
    revision: controls.revision,
  });
  const token = crypto.randomUUID();
  const contact = await op("CreateContact", {
    name: "Segment store " + token,
    email: token + "@example.test",
  });
  const connection = await op("CreateStoreConnection", {
    name: "Segment store " + token,
    evidence: "proof-" + token,
  });
  await op("BindStoreIdentity", {
    id: connection.id,
    subject: "buyer-" + token,
    contactId: contact.id,
    evidence: "proof-" + token,
    attest: true,
  });
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Contact segments" }).press("Enter");
  const section = page.getByRole("region", { name: "Contact segments" });
  await section.getByLabel("Segment name").fill("Store segment " + token);
  await section.getByLabel("Field").selectOption("storeOrderCount");
  await section.getByLabel("Store connection ID").fill(connection.id);
  await section.getByLabel("Operator").selectOption("range");
  await section.getByLabel("Maximum count").fill("1");
  await section.getByRole("button", { name: "Preview segment" }).press("Enter");
  await expect(section.getByText("1 matching contacts")).toBeVisible();
  await section.getByRole("button", { name: "Save segment" }).press("Enter");
  await expect(section.getByText("Segment saved.")).toBeVisible();
});
