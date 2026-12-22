import { expect, test } from "@playwright/test";
import { signIn } from "./fixture.ts";

test("initializes and edits a private proposal example without duplicating it", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Proposal templates" }).press("Enter");
  const section = page.getByRole("region", { name: "Proposal templates" });
  await section.getByRole("button", { name: "Initialize example" }).press("Enter");
  await expect(section.getByText("Template saved.")).toBeVisible();
  const title = "Proposal " + crypto.randomUUID().slice(0, 8);
  await section.getByLabel("Template title").fill(title);
  await section.getByRole("button", { name: "Save proposal template" }).press("Enter");
  await expect(section.getByLabel("Template title")).toHaveValue(title);
  await section.getByRole("button", { name: "Initialize example" }).press("Enter");
  await expect(section.getByLabel("Template title")).toHaveValue(title);
  await expect(section.getByLabel("Saved template").locator("option")).toHaveCount(2);
});

test("readers can view templates and cannot initialize or edit them", async ({ page, context }) => {
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Proposal templates" }).press("Enter");
  const section = page.getByRole("region", { name: "Proposal templates" });
  await expect(section.getByRole("button", { name: "Initialize example" })).toHaveCount(0);
  await expect(section.getByRole("button", { name: "Save proposal template" })).toHaveCount(0);
  await signIn(context, "submitter");
  await section.getByRole("button", { name: "Back to contacts" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("Access denied");
});
