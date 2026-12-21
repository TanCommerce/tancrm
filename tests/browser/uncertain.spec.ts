import { test, expect } from "@playwright/test";
import { signIn } from "./fixture.ts";

test("an interrupted response requires checking the directory and never resubmits", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-lost@example.test";
  let attempts = 0;
  await page.route("**/ops/tancrmCreateContact", async (route) => {
    attempts++;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort();
  });
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Add contact" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Unknown result");
  await page.getByLabel("Primary email").fill(email);
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByRole("alert")).toContainText("could not confirm");
  await expect(page.getByRole("button", { name: "Save contact" })).toHaveCount(0);
  await page.getByRole("button", { name: "Check directory" }).click();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByText(email)).toHaveCount(1);
  expect(attempts).toBe(1);
});
