import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("staff validate CSV and download a safe private export", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  await save(context, "=CSV " + token, token + "@example.test");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Contact CSV" }).click();
  const section = page.getByRole("region", { name: "Contact CSV" });
  await section
    .getByLabel("CSV text")
    .fill("name,email,status\nAlice,alice@example.test,lead\nBob,invalid,lead");
  await section.getByRole("button", { name: "Validate CSV" }).click();
  await expect(section.getByRole("region", { name: "CSV validation" })).toContainText(
    "Row 3: Invalid email.",
  );
  const download = page.waitForEvent("download");
  await section.getByRole("button", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toBe("tancrm-contacts.csv");
  await expect(section.getByRole("status")).toContainText(/Exported \d+ contacts/);
});

test("readers can export but cannot preflight", async ({ page, context }) => {
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Contact CSV" }).click();
  const section = page.getByRole("region", { name: "Contact CSV" });
  await expect(section.getByLabel("CSV text")).toHaveCount(0);
  await expect(section.getByRole("button", { name: "Download CSV" })).toBeVisible();
});
