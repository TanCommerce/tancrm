import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("assigns, reassigns and clears a private contact owner", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const name = "Owner " + token;
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Add contact" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Primary email").fill(token + "@example.test");
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByLabel("Staff owner reference").fill("staff-a");
  await page.getByRole("button", { name: "Assign owner" }).click();
  await expect(page.getByText("host:staff-a")).toBeVisible();
  await page.getByLabel("Staff owner reference").fill("staff-b");
  await page.getByRole("button", { name: "Assign owner" }).click();
  await expect(page.getByText("host:staff-b")).toBeVisible();
  await page.getByRole("button", { name: "Clear owner" }).click();
  await expect(page.getByText(/Staff owner: Unassigned/)).toBeVisible();
});

test("read-only staff cannot assign owners", async ({ page, context }) => {
  await signIn(context, "writer");
  const email = crypto.randomUUID() + "@example.test";
  await save(context, "Read owner", email);
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: /Read owner/ }).click();
  await expect(page.getByLabel("Staff owner reference")).toHaveCount(0);
});

test("clears private ownership after a denied assignment", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Private owner " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Private owner " + token) }).click();
  await page.route("**/ops/tancrmSetContactOwner", (route) =>
    route.fulfill({ status: 403, body: "{}" }),
  );
  await page.getByLabel("Staff owner reference").fill("staff-a");
  await page.getByRole("button", { name: "Assign owner" }).click();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.getByLabel("Staff owner reference")).toHaveCount(0);
});
