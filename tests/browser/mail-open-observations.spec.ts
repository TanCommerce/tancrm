import { expect, test } from "@playwright/test";
import { origin, save, signIn } from "./fixture.ts";

test("shows verified opens separately from provider acceptance", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Open history " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp("Open history " + token) }).click();
  const mail = page.getByRole("region", { name: "Contact mail" });
  await mail.getByRole("button", { name: "Compose message" }).click();
  await mail.getByLabel("Purpose").fill("service-update");
  await mail.getByLabel("Subject").fill("Open test " + token);
  await mail.getByLabel("Message", { exact: true }).fill("Private message");
  await mail.getByRole("button", { name: "Queue message" }).click();
  await expect(mail.getByText("Open test " + token)).toBeVisible();
  const search = await context.request.post(origin + "/api/cms/v1/ops/tancrmSearchContacts", {
    headers: { origin },
    data: { query: email, offset: 0, limit: 25 },
  });
  expect(search.status()).toBe(200);
  const contactId = (await search.json()).result.items[0].id as string;
  const history = await context.request.post(origin + "/api/cms/v1/ops/tancrmListContactMail", {
    headers: { origin },
    data: { contactId },
  });
  const mailId = (await history.json()).result.items[0].id as string;
  const observed = await context.request.post(origin + "/api/mail-open-fixture", {
    headers: { origin },
    data: { mailId, observedAt: new Date().toISOString() },
  });
  expect(observed.status()).toBe(200);
  await page.reload();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp("Open history " + token) }).click();
  await expect(mail.getByText("accepted", { exact: true })).toBeVisible();
  await expect(mail.getByText("Open observations 1")).toBeVisible();
});
