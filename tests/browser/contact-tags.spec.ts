import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("creates, assigns, renames and archives shared contact tags", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Tagged " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Tagged " + token) }).click();
  const section = page.getByRole("region", { name: "Contact tags" });
  await section.getByLabel("Tag label").fill("Priority " + token);
  await section.getByRole("button", { name: "Save tag", exact: true }).press("Enter");
  await section.getByRole("checkbox", { name: "Priority " + token, exact: true }).check();
  await section.getByRole("button", { name: "Save tags", exact: true }).press("Enter");
  await expect(
    section.getByRole("checkbox", { name: "Priority " + token, exact: true }),
  ).toBeChecked();
  await section.getByLabel("Tag to edit").selectOption({ label: "Priority " + token });
  await section.getByLabel("Tag label").fill("VIP " + token);
  await section.getByRole("button", { name: "Save tag", exact: true }).press("Enter");
  await expect(section.getByRole("checkbox", { name: "VIP " + token, exact: true })).toBeChecked();
  await section.getByLabel("Tag to edit").selectOption({ label: "VIP " + token });
  await section.getByRole("button", { name: "Archive tag" }).press("Enter");
  await expect(section.getByRole("checkbox", { name: "VIP " + token, exact: true })).toHaveCount(0);
});

test("readers see tags without mutation controls and denial clears private data", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Tag reader " + token, email);
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Tag reader " + token) }).click();
  const section = page.getByRole("region", { name: "Contact tags" });
  await expect(section.getByText("No tags")).toBeVisible();
  await expect(section.getByRole("button", { name: "Save tags" })).toHaveCount(0);
  await signIn(context, "submitter");
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(section).toHaveCount(0);
});
