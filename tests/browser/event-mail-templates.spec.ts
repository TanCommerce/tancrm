import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("previews and saves a private template and queues its rendered snapshot", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const name = "Template recipient " + token;
  const email = token + "@example.test";
  await save(context, name, email);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Mail templates" }).click();
  const editor = page.getByRole("region", { name: "Event mail templates" });
  await editor
    .getByRole("combobox", { name: "Event", exact: true })
    .selectOption("contact-message");
  await editor.getByLabel("Template subject").fill("Update {{contact.name}} " + token);
  await editor.getByLabel("Template body").fill("{{message.content}}");
  await editor.getByRole("button", { name: "Preview with example data" }).click();
  await expect(editor.getByRole("region", { name: "Template preview" })).toContainText(
    "Update Example contact",
  );
  await editor.getByRole("button", { name: "Save template" }).click();
  await expect(editor.getByRole("button", { name: "Save template" })).toBeEnabled();
  await editor.getByRole("button", { name: "Back to contacts" }).click();
  await expect(page.getByRole("list", { name: "Contacts" })).toBeVisible();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  const mail = page.getByRole("region", { name: "Contact mail" });
  await mail.getByRole("button", { name: "Compose message" }).click();
  await mail.getByLabel("Purpose").fill("service-update");
  await mail.getByLabel("Use contact template").check();
  await mail.getByLabel("Message", { exact: true }).fill("Private content");
  await mail.getByRole("button", { name: "Queue message" }).click();
  await expect(mail.getByText("Update " + name + " " + token)).toBeVisible();
  await signIn(context, "reader");
  await page.reload();
  await page.getByRole("button", { name: "Mail templates" }).click();
  await expect(editor.getByRole("button", { name: "Save template" })).toHaveCount(0);
});
