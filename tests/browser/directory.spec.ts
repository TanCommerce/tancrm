import { expect, test } from "@playwright/test";
import { checkPrivacy, save, signIn } from "./fixture.ts";

test("finds contacts across pages and restores the filtered directory by keyboard", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const term = info.project.name + "garden";
  for (let i = 0; i < 27; i++) {
    await save(context, term + " " + i, term + i + "@example.test", i === 26 ? "customer" : "lead");
  }
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  const search = page.getByRole("searchbox");
  await search.fill(term.toUpperCase());
  await search.press("Enter");
  const filter = page.getByLabel("Filter by status");
  await filter.selectOption("lead");
  const rows = page.getByRole("list", { name: "Contacts" }).getByRole("button");
  await expect(rows).toHaveCount(25);
  await expect(page.getByText(term + " 26", { exact: true })).toHaveCount(0);
  await checkPrivacy(page, [term, term.toUpperCase()]);
  const first = await rows.allTextContents();
  await page.getByRole("button", { name: "Next" }).press("Enter");
  await expect(rows).toHaveCount(1);
  expect(new Set([...first, ...(await rows.allTextContents())]).size).toBe(26);
  await rows.first().press("Enter");
  await expect(page.getByText("Primary email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit contact" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to contacts" }).press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(search).toHaveValue(term.toUpperCase());
  await page.getByRole("button", { name: "Previous" }).press("Enter");
  await expect(rows).toHaveCount(25);
  await filter.selectOption("customer");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(term + " 26");
  await search.fill("%_");
  await search.press("Enter");
  await expect(page.getByText("No matching contacts")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).press("Enter");
  await expect(rows).toHaveCount(25);
  await expect(filter).toHaveValue("");
});

test("a slow older search cannot replace the new result", async ({ page, context }, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-slow@example.test";
  await save(context, "Older match", email);
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  const field = page.getByRole("searchbox");
  await expect(page.getByText("Loading contacts…")).toHaveCount(0);
  await expect(field).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/ops/tancrmSearchContacts",
    async (route) => {
      const response = await route.fetch();
      await gate;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  const sent = page.waitForRequest("**/ops/tancrmSearchContacts");
  await field.fill(email);
  await field.press("Enter");
  await sent;
  await expect(page.getByText("Loading contacts…")).toBeVisible();
  await field.fill("newer-no-match");
  await field.press("Enter");
  await expect(page.getByText("No matching contacts")).toBeVisible();
  const done = page.waitForResponse("**/ops/tancrmSearchContacts");
  release();
  await done;
  await expect(field).toHaveValue("newer-no-match");
  await expect(page.getByText("No matching contacts")).toBeVisible();
  await expect(page.getByText(email)).toHaveCount(0);
});

test("a removed contact offers a safe return", async ({ page, context }, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-gone@example.test";
  await save(context, "Missing record", email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.route("**/ops/tancrmGetContact", (route) => route.fulfill({ status: 404 }), {
    times: 1,
  });
  await page.getByRole("button", { name: /Missing record/ }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("no longer available");
  await expect(page.getByRole("button", { name: "Edit contact" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to contacts" }).press("Enter");
  await expect(page.getByRole("searchbox")).toHaveValue(email);
});
