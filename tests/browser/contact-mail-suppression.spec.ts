import { expect, test } from "@playwright/test";
import { checkPrivacy, save, signIn } from "./fixture.ts";

test("records private mail suppression and clears it with evidence", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Mail preference " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp("Mail preference " + token) }).click();
  const section = page.getByRole("region", { name: "Mail preference" });
  await expect(section.getByText("Mail not suppressed")).toBeVisible();
  await section.getByLabel("Evidence reference").fill("evidence:browser");
  await section.getByRole("button", { name: "Suppress mail" }).press("Enter");
  await expect(section.getByText("Do not email")).toBeVisible();
  await expect(section.getByRole("list", { name: "Mail preference history" })).toContainText(
    "Suppressed",
  );
  await section.getByLabel("Evidence reference").fill("evidence:clear");
  await section.getByRole("button", { name: "Clear mail suppression" }).press("Enter");
  await expect(section.getByText("Mail not suppressed")).toBeVisible();
  await expect(section.getByRole("list", { name: "Mail preference history" })).toContainText(
    "Cleared",
  );
  await checkPrivacy(page, [email, "evidence:browser", "evidence:clear"]);
  await signIn(context, "reader");
  await page.reload();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp("Mail preference " + token) }).click();
  await expect(section.getByText("Mail not suppressed")).toBeVisible();
  await expect(section.getByLabel("Evidence reference")).toHaveCount(0);
});
