import { expect, test } from "@playwright/test";
import { checkPrivacy, save, signIn } from "./fixture.ts";

test("queues private contact mail and recovers an interrupted scheduling response", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Mail recipient " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp("Mail recipient " + token) }).click();
  const section = page.getByRole("region", { name: "Contact mail" });
  await section.getByRole("button", { name: "Compose message" }).click();
  await section.getByLabel("Purpose").fill("service-update");
  await section.getByLabel("Subject").fill("Update " + token);
  await section.getByLabel("Message", { exact: true }).fill("Private message " + token);
  let interrupted = false;
  await page.route("**/ops/tancrmScheduleContactMail", async (route) => {
    if (!interrupted) {
      interrupted = true;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await section.getByRole("button", { name: "Queue message" }).press("Enter");
  await expect(section.getByRole("alert")).toContainText("uncertain");
  await section.getByRole("button", { name: "Retry same message" }).press("Enter");
  await expect(section.getByText("Update " + token)).toHaveCount(1);
  await expect(section.getByText("pending", { exact: true })).toBeVisible();
  await checkPrivacy(page, [email, "Private message " + token]);
  await signIn(context, "reader");
  await page.reload();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp("Mail recipient " + token) }).click();
  await expect(section.getByText("Update " + token)).toBeVisible();
  await expect(section.getByRole("button", { name: "Compose message" })).toHaveCount(0);
});
