import { expect, test } from "@playwright/test";
import { signIn } from "./fixture.ts";

test("staff can inspect and repeat environment checks by keyboard", async ({ page, context }) => {
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Environment checks" }).press("Enter");
  await expect(page.getByRole("heading", { name: "CRM environment checks" })).toBeFocused();
  const checks = page.getByRole("list", { name: "Environment checks" });
  await expect(checks.getByRole("listitem")).toHaveCount(4);
  await expect(checks).toContainText("CRM storage");
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/ops/tancrmCheckEnvironment")),
    page.getByRole("button", { name: "Run checks again" }).press("Enter"),
  ]);
  await expect(checks.getByRole("listitem")).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await signIn(context, "submitter");
  await page.getByRole("button", { name: "Run checks again" }).press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "Access denied. You need permission to read contacts.",
  );
  await expect(checks).toHaveCount(0);
});
