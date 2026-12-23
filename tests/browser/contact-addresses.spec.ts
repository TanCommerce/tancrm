import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { checkPrivacy, openEditor, origin, save, signIn } from "./fixture.ts";

async function expectNoHorizontalOverflow(page: Page) {
  const hasOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth > window.innerWidth ||
      document.body.scrollWidth > window.innerWidth,
  );
  expect(hasOverflow).toBe(false);
}

test("a staff writer can edit and reopen a partial main address", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-main-address@example.test";
  await save(context, "Address contact", email);
  await openEditor(page, email);
  await expectNoHorizontalOverflow(page);

  const line1 = page.getByLabel("Address line 1", { exact: true });
  const city = page.getByLabel("City", { exact: true });
  await expect(line1).toBeVisible();
  await expect(line1).toHaveAttribute("maxlength", "200");
  await line1.fill("17 Harbor Road");
  await city.fill("Portland");
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByText("17 Harbor Road", { exact: true })).toBeVisible();
  await expect(page.getByText("Portland", { exact: true })).toBeVisible();
  await checkPrivacy(page, [email, "17 Harbor Road", "Portland"]);

  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await expect(line1).toHaveValue("17 Harbor Road");
  await expect(city).toHaveValue("Portland");
});

test("staff can label the second address and hide it without removing stored values", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const currentSettingsResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmGetContactAddressSettings",
    { data: {}, headers: { origin } },
  );
  expect(currentSettingsResponse.status()).toBe(200);
  const currentSettings = (await currentSettingsResponse.json()).result as { revision: number };
  const resetSettings = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmUpdateContactAddressSettings",
    {
      data: {
        secondAddressEnabled: true,
        secondAddressLabel: "Second Address",
        revision: currentSettings.revision,
      },
      headers: { origin },
    },
  );
  expect(resetSettings.status()).toBe(200);
  const email = info.project.name + "-second-address@example.test";
  const created = await context.request.post(origin + "/api/cms/v1/ops/tancrmCreateContact", {
    data: {
      name: "Two address contact",
      email,
      address1: "17 Harbor Road",
      secondaryAddress1: "4 Market Street",
      secondaryCity: "Bath",
    },
    headers: { origin },
  });
  expect(created.status(), await created.text()).toBe(200);

  await page.goto("/staff/contacts");
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Address settings" }).press("Enter");
  await expectNoHorizontalOverflow(page);
  const enabled = page.getByLabel("Enable second address", { exact: true });
  const label = page.getByLabel("Second address label", { exact: true });
  await expect(enabled).toBeChecked();
  await expect(label).toHaveValue("Second Address");
  await expect(label).toHaveAttribute("maxlength", "80");
  await label.fill("Shipping");
  await enabled.uncheck();
  await page.getByRole("button", { name: "Save address settings" }).press("Enter");

  await openEditor(page, email);
  await expectNoHorizontalOverflow(page);
  await expect(page.getByLabel("Shipping address line 1", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).press("Enter");

  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Address settings" }).press("Enter");
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  await page.getByRole("button", { name: "Save address settings" }).press("Enter");
  await openEditor(page, email);
  const secondaryAddress = page.getByLabel("Shipping address line 1", { exact: true });
  await expect(secondaryAddress).toHaveAttribute("maxlength", "200");
  await expect(secondaryAddress).toHaveValue("4 Market Street");
  await page.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(page.getByText("4 Market Street", { exact: true })).toBeVisible();
  await checkPrivacy(page, [email, "4 Market Street", "Bath"]);
});

test("partial address edits preserve omitted fields, clear explicitly and recover from stale access", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-partial-address@example.test";
  const created = await context.request.post(origin + "/api/cms/v1/ops/tancrmCreateContact", {
    data: {
      name: "Partial address contact",
      email,
      address1: "17 Harbor Road",
      address2: "Suite 2",
      city: "Portland",
      secondaryAddress1: "4 Market Street",
      secondaryCity: "Bath",
    },
    headers: { origin },
  });
  expect(created.status()).toBe(200);
  const person = (await created.json()).result as {
    id: string;
    revision: number;
    name: string;
    email: string;
    status: "lead" | "customer";
    address1: string;
    address2: string;
    city: string;
    secondaryAddress1: string;
    secondaryCity: string;
  };

  await openEditor(page, email);
  await page.getByLabel("City", { exact: true }).fill("Bristol");
  await page.route(
    "**/ops/tancrmUpdateContact",
    async (route) => {
      const draft = route.request().postDataJSON() as Record<string, unknown>;
      delete draft.address2;
      delete draft.secondaryAddress1;
      delete draft.secondaryCity;
      await route.fulfill({ response: await route.fetch({ postData: JSON.stringify(draft) }) });
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByText("Bristol", { exact: true })).toBeVisible();
  await expect(page.getByText("Suite 2", { exact: true })).toBeVisible();
  await expect(page.getByText("4 Market Street", { exact: true })).toBeVisible();
  await expect(page.getByText("Bath", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await page.getByLabel("Address line 2", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByText("Suite 2", { exact: true })).toHaveCount(0);
  await expect(page.getByText("4 Market Street", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await page.getByLabel("City", { exact: true }).fill("Oxford");
  const latestResponse = await context.request.post(origin + "/api/cms/v1/ops/tancrmGetContact", {
    data: { id: person.id },
    headers: { origin },
  });
  expect(latestResponse.status()).toBe(200);
  const latest = (await latestResponse.json()).result;
  const concurrent = await context.request.post(origin + "/api/cms/v1/ops/tancrmUpdateContact", {
    data: { ...latest, city: "Concurrent city" },
    headers: { origin },
  });
  expect(concurrent.status()).toBe(200);
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("This contact changed");
  await page.getByRole("button", { name: "Reload current contact" }).press("Enter");
  await expect(page.getByText("Concurrent city", { exact: true })).toBeVisible();
  await expect(page.getByText("4 Market Street", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await page.getByLabel("City", { exact: true }).fill("Unsaved address change");
  await page.route("**/ops/tancrmUpdateContact", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: '{"error":{"code":"FORBIDDEN"}}',
    }),
  );
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await expect(page.getByText("4 Market Street", { exact: true })).toHaveCount(0);
  await checkPrivacy(page, [email, "4 Market Street", "Concurrent city", "Unsaved address change"]);
});
