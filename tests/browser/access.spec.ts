import { test, expect } from "@playwright/test";
import { signIn } from "./fixture.ts";

test("installs Contacts beside the existing CMS content and public article", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "A guide to the garden" })).toBeVisible();
  await signIn(context, "reader");
  await page.goto("/staff/content");
  await expect(page.getByText("A guide to the garden")).toBeVisible();
  await expect(page.getByText("CRM contacts")).toHaveCount(0);
  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/contacts$/);
  await expect(page.getByRole("searchbox")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add contact" })).toHaveCount(0);
});

for (const user of ["visitor", "client", "staff", "submitter"]) {
  test("protects direct access for " + user, async ({ page, context }) => {
    if (user !== "visitor") {
      await signIn(context, user);
    }
    await page.goto("/staff/contacts");
    await expect(page.getByRole("main")).toContainText(/access required|access denied/i);
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await expect(page.getByText(/@example\.test/)).toHaveCount(0);
  });
}

test("a failed read offers a retry and a later denial clears the search", async ({
  page,
  context,
}) => {
  await signIn(context, "reader");
  await page.route("**/ops/tancrmSearchContacts", (route) => route.abort(), { times: 1 });
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Loading contacts…")).toHaveCount(0);
  const field = page.getByRole("searchbox");
  await field.fill("private query");
  await signIn(context, "submitter");
  await field.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(field).toHaveCount(0);
  await signIn(context, "reader");
  await page.getByRole("button", { name: "Check access" }).click();
  await expect(field).toHaveValue("");
});

test("only a writer gets first-contact instructions for an empty result set", async ({
  page,
  context,
}) => {
  await page.route("**/ops/tancrmSearchContacts", (route) =>
    route.fulfill({ json: { result: { items: [], hasMore: false } } }),
  );
  for (const user of ["reader", "writer"]) {
    await signIn(context, user);
    await page.goto("/staff/contacts");
    await expect(page.getByText("No contacts yet")).toBeVisible();
    await expect(page.getByText(/register your first lead/)).toHaveCount(user === "writer" ? 1 : 0);
    await expect(page.getByRole("button", { name: "Add contact" })).toHaveCount(
      user === "writer" ? 1 : 0,
    );
  }
});
