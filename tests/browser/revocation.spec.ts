import { test, expect } from "@playwright/test";
import { openEditor, save, signIn } from "./fixture.ts";

for (const role of ["reader", "submitter"]) {
  test(
    "clears private state after the session changes to " + role,
    async ({ page, context }, info) => {
      const email = info.project.name + "-revoke-" + role + "@example.test";
      await signIn(context, "writer");
      await save(context, "Private owner", email);
      await openEditor(page, email);
      await page.getByLabel("Name", { exact: true }).fill("Unsaved draft");
      await signIn(context, role);
      await page.getByRole("button", { name: "Save contact" }).click();
      await expect(page.getByRole("alert")).toContainText("Access denied");
      await expect(page.getByText(email)).toHaveCount(0);
      await expect(page.getByRole("textbox")).toHaveCount(0);
      await expect(page.getByRole("searchbox")).toHaveCount(0);
      await signIn(context, "reader");
      await page.getByRole("button", { name: "Check access" }).press("Enter");
      await expect(page.getByRole("searchbox")).toHaveValue("");
      await page.getByRole("searchbox").fill(email);
      await page.getByRole("searchbox").press("Enter");
      await page.getByRole("list", { name: "Contacts" }).getByRole("button").press("Enter");
      await expect(page.getByRole("heading", { name: "Private owner" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Edit contact" })).toHaveCount(0);
    },
  );
}
test("a removed contact cannot be saved again", async ({ page, context }, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-missing@example.test";
  await save(context, "Missing", email);
  await openEditor(page, email);
  await page.route("**/ops/tancrmUpdateContact", (route) => route.fulfill({ status: 404 }));
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByRole("alert")).toContainText("no longer available");
  await expect(page.getByRole("button", { name: "Save contact" })).toHaveCount(0);
});

test("a late denial clears newer data even if a save response is in flight", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  await page.goto("/staff/contacts");
  const add = page.getByRole("button", { name: "Add contact" });
  await expect(add).toBeVisible();
  let deny!: () => void;
  const heldRead = new Promise<void>((resolve) => {
    deny = resolve;
  });
  await page.route(
    "**/ops/tancrmSearchContacts",
    async (route) => {
      await heldRead;
      await route.fulfill({ status: 403 });
    },
    { times: 1 },
  );
  const pending = page.waitForRequest("**/ops/tancrmSearchContacts");
  await page.getByRole("searchbox").press("Enter");
  await pending;
  await page.getByRole("searchbox").press("Enter");
  await add.click();
  const email = info.project.name + "-late@example.test";
  await page.getByLabel("Name", { exact: true }).fill("Late result");
  await page.getByLabel("Primary email").fill(email);
  let finish!: () => void;
  const heldSave = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/ops/tancrmCreateContact", async (route) => {
    const response = await route.fetch();
    await heldSave;
    await route.fulfill({ response });
  });
  const writing = page.waitForRequest("**/ops/tancrmCreateContact");
  await page.getByRole("button", { name: "Save contact" }).click();
  await writing;
  deny();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  const returned = page.waitForResponse("**/ops/tancrmCreateContact");
  finish();
  await (await returned).finished();
  await page.getByRole("button", { name: "Check access" }).focus();
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("Access denied");
});
