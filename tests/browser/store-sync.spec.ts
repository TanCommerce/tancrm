import { expect, test } from "@playwright/test";
import { origin, signIn } from "./fixture.ts";

test("mounted store sync verifies, binds, replays and disconnects", async ({ page, context }) => {
  await signIn(context, "writer");
  const op = async (name: string, data: object) => {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, {
      headers: { origin },
      data,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  };
  const controls = await op("GetFeatureControls", {});
  await op("UpdateFeatureControls", {
    key: "woo-sync",
    enabled: true,
    revision: controls.revision,
  });
  const suffix = crypto.randomUUID();
  const contact = await op("CreateContact", {
    name: "Store fixture",
    email: "store-" + suffix + "@example.test",
  });
  const connection = await op("CreateStoreConnection", {
    name: "Store fixture",
    evidence: "fixture-" + suffix,
  });
  await op("BindStoreIdentity", {
    id: connection.id,
    subject: "account-" + suffix,
    contactId: contact.id,
    evidence: "proof-" + suffix,
    attest: true,
  });
  const url = origin + "/api/store-sync/" + connection.id;
  const event = {
    eventId: "event-" + suffix,
    orderId: "order-" + suffix,
    subject: "account-" + suffix,
    version: 1,
    lifecycle: "active",
    status: "completed",
    currency: "USD",
    totalMinor: 6000,
    refundedMinor: 0,
  };
  const headers = { authorization: "Bearer " + process.env.TANCRM_TEST_SESSION };
  expect((await context.request.post(url, { data: event })).status()).toBe(403);
  const received = await context.request.post(url, { headers, data: event });
  expect(await received.json()).toMatchObject({ state: "applied", replayed: false });
  expect(await (await context.request.post(url, { headers, data: event })).json()).toMatchObject({
    replayed: true,
  });
  const orders = await op("ListStoreOrders", { id: connection.id });
  expect(orders).toHaveLength(1);
  await op("DisconnectStore", { id: connection.id, confirm: true });
  expect((await context.request.post(url, { headers, data: event })).status()).toBe(403);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Store synchronization" }).click();
  await expect(page.getByRole("heading", { name: "Store synchronization" })).toBeVisible();
});

test("staff configure revisioned store mappings", async ({ page, context }) => {
  await signIn(context, "writer");
  const op = async (name: string, data: object) => {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, {
      headers: { origin },
      data,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  };
  const controls = await op("GetFeatureControls", {});
  await op("UpdateFeatureControls", {
    key: "woo-sync",
    enabled: true,
    revision: controls.revision,
  });
  const suffix = crypto.randomUUID();
  const connection = await op("CreateStoreConnection", {
    name: "Mapping " + suffix,
    evidence: "fixture-" + suffix,
  });
  const tag = await op("SaveContactTag", { label: "Product " + suffix, revision: 0 });
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Store synchronization" }).click();
  const section = page.getByRole("region", { name: "Store synchronization" });
  await section.getByRole("combobox", { name: "Connection" }).selectOption(connection.id);
  await section.getByRole("button", { name: "Edit mappings" }).click();
  const field = section.getByLabel("Store mapping settings");
  const mapping = JSON.parse(await field.inputValue());
  mapping.productTags = { sku: tag.id };
  await field.fill(JSON.stringify(mapping));
  await section.getByRole("button", { name: "Save mappings" }).click();
  await expect(section.getByRole("status")).toContainText("Mappings saved");
  expect((await op("GetStoreMapping", { id: connection.id })).productTags).toEqual({ sku: tag.id });
});

test("staff see one linked invoice through store lifecycle changes", async ({ page, context }) => {
  await signIn(context, "writer");
  const op = async (name: string, data: object) => {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, {
      headers: { origin },
      data,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  };
  const controls = await op("GetFeatureControls", {});
  await op("UpdateFeatureControls", {
    key: "woo-sync",
    enabled: true,
    revision: controls.revision,
  });
  const suffix = crypto.randomUUID();
  const contact = await op("CreateContact", {
    name: "Invoice buyer",
    email: "invoice-" + suffix + "@example.test",
  });
  const c = await op("CreateStoreConnection", {
    name: "Invoice store",
    evidence: "store-" + suffix,
  });
  await op("BindStoreIdentity", {
    id: c.id,
    subject: "buyer-" + suffix,
    contactId: contact.id,
    evidence: "proof-" + suffix,
    attest: true,
  });
  const mapping = await op("GetStoreMapping", { id: c.id });
  await op("SaveStoreMapping", { id: c.id, mapping: { ...mapping, createInvoice: true } });
  const event = {
    eventId: "paid-" + suffix,
    orderId: "order-" + suffix,
    subject: "buyer-" + suffix,
    version: 1,
    lifecycle: "active",
    status: "completed",
    currency: "USD",
    totalMinor: 6000,
    refundedMinor: 0,
    invoicePricing: {
      currency: "USD",
      lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: 6000, taxBps: 0 }],
    },
  };
  const send = (data: object) =>
    context.request.post(origin + "/api/store-sync/" + c.id, {
      headers: { authorization: "Bearer " + process.env.TANCRM_TEST_SESSION },
      data,
    });
  expect(await (await send(event)).json()).toMatchObject({ state: "applied" });
  expect(await (await send(event)).json()).toMatchObject({ replayed: true });
  let invoices = (await op("ListInvoices", { contactId: contact.id })).items;
  expect(invoices).toHaveLength(1);
  expect(invoices[0].state).toBe("issued");
  await send({ ...event, eventId: "trash-" + suffix, version: 2, lifecycle: "trash" });
  invoices = (await op("ListInvoices", { contactId: contact.id })).items;
  expect(invoices[0].state).toBe("deleted");
  await page.goto("/staff/contacts");
  await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible();
});
