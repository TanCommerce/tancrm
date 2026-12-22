import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("staff can run private growth and value reports", async ({ page, context }) => {
  await signIn(context, "reader");
  const token = crypto.randomUUID().slice(0, 8);
  await signIn(context, "writer");
  await save(context, "Report " + token, token + "@example.test");
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "CRM reports" }).press("Enter");
  const reports = page.getByRole("region", { name: "CRM reports" });
  await reports.getByRole("button", { name: "Run growth report" }).press("Enter");
  await expect(reports.getByRole("region", { name: "Growth results" })).toContainText(
    /active contacts/,
  );
  const values = page.waitForResponse((r) => r.url().endsWith("tancrmGetContactValueReport"));
  await reports.getByRole("button", { name: "Run contact value report" }).click();
  expect((await values).status()).toBe(200);
  await expect(reports.getByRole("button", { name: "Run growth report" })).toBeEnabled();
  await expect(reports.getByRole("alert")).toHaveCount(0);
  await signIn(context, "submitter");
  const denied = page.waitForResponse((r) => r.url().endsWith("tancrmGetGrowthReport"));
  await reports.getByRole("button", { name: "Run growth report" }).click();
  expect((await denied).status()).toBe(403);
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(reports).toHaveCount(0);
});
