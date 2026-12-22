import { expect, test } from "@playwright/test";
import { checkPrivacy, origin, signIn } from "./fixture.ts";

test("creates, searches and revision-edits a company by keyboard without storing private values", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  await page.goto("/staff/companies");
  const add = page.getByRole("button", { name: "Add company" });
  await expect(add).toBeVisible();
  await add.press("Enter");
  const name = page.getByLabel("Company name", { exact: true });
  const token = crypto.randomUUID().slice(0, 8);
  const companyName = info.project.name + " Cedar Grove Group " + token;
  const email = info.project.name + "-" + token + "-private-company@example.test";
  await expect(name).toBeFocused();
  await name.fill("Uncommitted company");
  await page.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(add).toBeFocused();
  await add.press("Enter");
  await name.fill(companyName);
  const address = page.getByLabel("Business email", { exact: true });
  await address.fill("not-an-email");
  const save = page.getByRole("button", { name: "Save company" });
  await save.press("Enter");
  await expect(address).toHaveAttribute("aria-invalid", "true");
  await address.fill(email);
  await checkPrivacy(page, [companyName, email]);
  await save.press("Enter");
  await expect(page.getByRole("heading", { name: companyName })).toBeFocused();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await checkPrivacy(page, [companyName, email]);
  await page.getByRole("button", { name: "Back to companies" }).press("Enter");
  const search = page.getByRole("searchbox", { name: "Search companies" });
  await search.fill(companyName);
  await search.press("Enter");
  await page.getByRole("list", { name: "Companies" }).getByRole("button").press("Enter");
  await page.getByRole("button", { name: "Edit company" }).press("Enter");
  const editedName = info.project.name + " Cedar Grove Holdings";
  await page.getByLabel("Company name", { exact: true }).fill(editedName);
  await page.getByRole("button", { name: "Save company" }).press("Enter");
  await expect(page.getByRole("heading", { name: editedName })).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Company business activity" }).getByText(/Company created/),
  ).toBeVisible();
  await checkPrivacy(page, [editedName, email]);
  expect(new URL(page.url()).origin).toBe(origin);
});

test("a stale company edit shows a recoverable conflict and reloads the winner", async ({
  page,
  context,
  browser,
}, info) => {
  await signIn(context, "writer");
  const companyName = info.project.name + " Stale target " + crypto.randomUUID().slice(0, 8);
  const created = await context.request.post(origin + "/api/cms/v1/ops/tancrmCreateCompany", {
    data: { name: companyName },
    headers: { origin },
  });
  expect(created.status()).toBe(200);
  const company = (
    (await created.json()) as { result: { id: string; revision: number; status: string } }
  ).result;
  await page.goto("/staff/companies");
  await page.getByRole("searchbox", { name: "Search companies" }).fill(companyName);
  await page.getByRole("searchbox", { name: "Search companies" }).press("Enter");
  await page.getByRole("list", { name: "Companies" }).getByRole("button").press("Enter");
  await expect(page.getByRole("heading", { name: companyName })).toBeVisible();
  await page.getByRole("button", { name: "Edit company" }).press("Enter");

  const second = await browser.newContext({ baseURL: origin, viewport: page.viewportSize() });
  try {
    await signIn(second, "second");
    const competing = await second.request.post(origin + "/api/cms/v1/ops/tancrmUpdateCompany", {
      data: {
        id: company.id,
        revision: company.revision,
        name: "Winning version",
        status: company.status,
      },
      headers: { origin },
    });
    expect(competing.status()).toBe(200);
  } finally {
    await second.close();
  }
  await page.getByLabel("Company name", { exact: true }).fill("Stale input");
  await page.getByRole("button", { name: "Save company" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("changed");
  await page.getByRole("button", { name: "Reload current company" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Winning version" })).toBeFocused();
  await checkPrivacy(page, ["Winning version"]);
});

test("a staff session without a current CRM read grant sees no private company details", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-denied-company@example.test";
  const seed = await context.request.post(origin + "/api/cms/v1/ops/tancrmCreateCompany", {
    data: { name: "Denied company fixture", email },
    headers: { origin },
  });
  expect(seed.status()).toBe(200);
  await signIn(context, "submitter");
  await page.goto("/staff/companies");
  await expect(page.getByRole("alert")).toContainText("permission");
  await expect(page.getByText("Denied company fixture")).toHaveCount(0);
  await expect(page.getByText(email)).toHaveCount(0);
  await checkPrivacy(page, ["Denied company fixture", email]);
});

test("links one company to a person and unlinks it while another company remains", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const personName = info.project.name + " Relationship person " + token;
  const personEmail = info.project.name + "-relationship-" + token + "@example.test";
  const firstName = info.project.name + " First company " + token;
  const secondName = info.project.name + " Second company " + token;
  const [firstResponse, secondResponse, personResponse] = await Promise.all([
    context.request.post(origin + "/api/cms/v1/ops/tancrmCreateCompany", {
      data: { name: firstName },
      headers: { origin },
    }),
    context.request.post(origin + "/api/cms/v1/ops/tancrmCreateCompany", {
      data: { name: secondName },
      headers: { origin },
    }),
    context.request.post(origin + "/api/cms/v1/ops/tancrmCreateContact", {
      data: { name: personName, email: personEmail },
      headers: { origin },
    }),
  ]);
  expect(firstResponse.status()).toBe(200);
  expect(secondResponse.status()).toBe(200);
  expect(personResponse.status()).toBe(200);
  const first = ((await firstResponse.json()) as { result: { id: string } }).result;
  const second = ((await secondResponse.json()) as { result: { id: string } }).result;
  const person = ((await personResponse.json()) as { result: { id: string } }).result;
  const existingLink = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmAssociateCompany",
    {
      data: { contactId: person.id, companyId: second.id },
      headers: { origin },
    },
  );
  expect(existingLink.status()).toBe(200);

  await page.goto("/staff/contacts");
  await page.getByRole("searchbox", { name: "Search contacts" }).fill(personEmail);
  await page.getByRole("searchbox", { name: "Search contacts" }).press("Enter");
  await page.getByRole("list", { name: "Contacts" }).getByRole("button").press("Enter");
  const relationships = page.getByRole("region", { name: "Company relationships" });
  await expect(relationships.getByText(secondName, { exact: true })).toBeVisible();
  await relationships.getByLabel("Company to link", { exact: true }).selectOption(first.id);
  await relationships.getByRole("button", { name: "Link company" }).press("Enter");
  await expect(relationships.getByText(firstName, { exact: true })).toBeVisible();
  await expect(relationships.getByText(secondName, { exact: true })).toBeVisible();
  await relationships.getByRole("button", { name: "Unlink " + firstName }).press("Enter");
  await expect(relationships.getByRole("button", { name: "Unlink " + firstName })).toHaveCount(0);
  await expect(relationships.getByText(secondName, { exact: true })).toBeVisible();
  await checkPrivacy(page, [personName, personEmail, firstName, secondName]);
});

test("confirms company removal, preserves the person and returns to the filtered directory", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const companyName = info.project.name + " Remove target " + token;
  const personName = info.project.name + " Preserved person " + token;
  const personEmail = info.project.name + "-preserved-" + token + "@example.test";
  const companyResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmCreateCompany",
    {
      data: { name: companyName },
      headers: { origin },
    },
  );
  const personResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmCreateContact",
    {
      data: { name: personName, email: personEmail },
      headers: { origin },
    },
  );
  expect(companyResponse.status()).toBe(200);
  expect(personResponse.status()).toBe(200);
  const company = ((await companyResponse.json()) as { result: { id: string } }).result;
  const person = ((await personResponse.json()) as { result: { id: string } }).result;
  const linked = await context.request.post(origin + "/api/cms/v1/ops/tancrmAssociateCompany", {
    data: { contactId: person.id, companyId: company.id },
    headers: { origin },
  });
  expect(linked.status()).toBe(200);

  await page.goto("/staff/companies");
  const search = page.getByRole("searchbox", { name: "Search companies" });
  await search.fill(companyName);
  await search.press("Enter");
  await page.getByRole("list", { name: "Companies" }).getByRole("button").press("Enter");
  await expect(page.getByRole("heading", { name: companyName })).toBeVisible();
  await expect(page.getByText(personName, { exact: true })).toBeVisible();

  const remove = page.getByRole("button", { name: "Remove company" });
  await remove.press("Enter");
  const confirmation = page.getByRole("alertdialog", { name: "Remove company" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel removal" }).press("Enter");
  await expect(page.getByRole("heading", { name: companyName })).toBeVisible();
  await expect(remove).toBeFocused();

  await remove.press("Enter");
  await confirmation.getByRole("button", { name: "Confirm removal" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Companies", exact: true })).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("preserved");
  await expect(search).toHaveValue(companyName);
  await expect(page.getByText("No matching companies")).toBeVisible();
  await checkPrivacy(page, [companyName, personName, personEmail]);
  const contact = await context.request.post(origin + "/api/cms/v1/ops/tancrmGetContact", {
    data: { id: person.id },
    headers: { origin },
  });
  expect(contact.status()).toBe(200);
});

test("a denied private relationship read clears the contact detail", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = info.project.name + "-relationship-denial-" + token + "@example.test";
  const companyResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmCreateCompany",
    {
      data: { name: info.project.name + " Hidden linked company " + token },
      headers: { origin },
    },
  );
  const contactResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmCreateContact",
    {
      data: { name: info.project.name + " Hidden linked person " + token, email },
      headers: { origin },
    },
  );
  const company = ((await companyResponse.json()) as { result: { id: string } }).result;
  const person = ((await contactResponse.json()) as { result: { id: string; name: string } })
    .result;
  await context.request.post(origin + "/api/cms/v1/ops/tancrmAssociateCompany", {
    data: { contactId: person.id, companyId: company.id },
    headers: { origin },
  });
  await page.route(
    "**/ops/tancrmContactCompanies",
    (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "FORBIDDEN", message: "Denied" } }),
      }),
    { times: 1 },
  );
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox", { name: "Search contacts" }).fill(email);
  await page.getByRole("searchbox", { name: "Search contacts" }).press("Enter");
  await page.getByRole("list", { name: "Contacts" }).getByRole("button").press("Enter");
  await expect(page.getByRole("alert")).toContainText("permission");
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.getByText(person.name)).toHaveCount(0);
  await checkPrivacy(page, [email, person.name]);
});
