import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("adds an internal note and safely retries an interrupted response", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Timeline " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Timeline " + token) }).click();
  const section = page.getByRole("region", { name: "Contact timeline" });
  await expect(section.getByText("Contact created", { exact: true })).toBeVisible();
  let interrupted = false;
  await page.route("**/ops/tancrmCreateContactNote", async (route) => {
    if (!interrupted) {
      interrupted = true;
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await section.getByLabel("Internal note").fill("Private timeline note " + token);
  await section.getByRole("button", { name: "Add internal note" }).press("Enter");
  await expect(section.getByRole("alert")).toContainText("uncertain");
  await section.getByRole("button", { name: "Retry same note" }).press("Enter");
  await expect(section.getByText("Private timeline note " + token)).toHaveCount(1);
});

test("readers cannot add notes and denied reads clear private data", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Timeline reader " + token, email);
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Timeline reader " + token) }).click();
  const section = page.getByRole("region", { name: "Contact timeline" });
  await expect(section).toBeVisible();
  await expect(section.getByLabel("Internal note")).toHaveCount(0);
  await signIn(context, "submitter");
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(section).toHaveCount(0);
});
