import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { defineCms, getCmsConfig } from "@tanstack/cms-core";
import { defineCmsDefinition, defineCollection } from "@tanstack/cms-core/definition";
import { closeStore, getStorage, listCollectionsMeta } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { z } from "zod";
import { tancrmDefinition } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";

const origin = "https://host.example.test";
let dataDir: string;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "tancrm-addresses-"));
  const host = defineCollection({
    name: "article",
    label: "Articles",
    titleField: "title",
    fields: [{ name: "title", label: "Title", type: "text", required: true }],
  });
  defineCms(defineCmsDefinition({ collections: [host], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir,
    storage: createPgliteStorage,
    roles: {
      cms00: [],
      cms01: ["content.write"],
      cms10: ["content.read"],
      cms11: ["content.read", "content.write"],
    },
    auth: {
      getUser: ({ request }) => {
        const id = request?.headers.get("x-test-staff");
        if (id === "writer") {
          return { id, role: "admin" };
        }
        if (!id) {
          return null;
        }
        const matrix = id.match(/^matrix-([01])([01])-([01])([01])$/);
        return matrix ? { id, role: `cms${matrix[1]}${matrix[2]}` } : null;
      },
    },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) => {
          if (userId === "writer") {
            return true;
          }
          const matrix = userId.match(/^matrix-([01])([01])-([01])([01])$/);
          return matrix?.[action === "read" ? 3 : 4] === "1";
        },
      }),
    ],
  });
});
afterAll(async () => {
  await closeStore();
  if (dataDir) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

function call(name: string, input: object, user = "writer") {
  return createCmsApiHandler()(
    new Request(new URL("/api/cms/v1/ops/" + name, origin), {
      method: "POST",
      headers: {
        "x-test-staff": user,
        origin,
        "content-type": "application/json",
        "x-cms-read-mode": "edit",
      },
      body: JSON.stringify(input),
    }),
  );
}

async function create(input: object) {
  const response = await call("tancrmCreateContact", input);
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return z
    .object({
      result: z.object({
        id: z.uuid(),
        name: z.string(),
        email: z.string(),
        status: z.enum(["lead", "customer"]),
        revision: z.int().positive(),
      }),
    })
    .parse(body).result;
}

function genericRead(name: string, input: object) {
  const url = new URL("/api/cms/v1/ops/" + name, origin);
  url.searchParams.set("input", JSON.stringify(input));
  return createCmsApiHandler()(
    new Request(url, {
      method: "GET",
      headers: { "x-test-staff": "writer", origin, "x-cms-read-mode": "edit" },
    }),
  );
}

function genericWrite(input: object) {
  return createCmsApiHandler()(
    new Request(new URL("/api/cms/v1/ops/save", origin), {
      method: "POST",
      headers: {
        "x-test-staff": "writer",
        origin,
        "content-type": "application/json",
        "x-cms-read-mode": "edit",
      },
      body: JSON.stringify(input),
    }),
  );
}

it("stores a partial main address privately on its contact", async () => {
  const created = await call("tancrmCreateContact", {
    name: "Morgan Address",
    email: "morgan-address@example.test",
    status: "lead",
    address1: "17 Harbor Road",
    city: "Portland",
    postcode: "04101",
  });
  expect(created.status).toBe(200);
  const createBody: unknown = await created.json();
  const person = z
    .object({
      result: z.object({
        id: z.uuid(),
        name: z.string(),
        email: z.string(),
        status: z.enum(["lead", "customer"]),
        address1: z.string(),
        city: z.string(),
        postcode: z.string(),
        revision: z.int().positive(),
      }),
    })
    .parse(createBody).result;
  expect(person).toMatchObject({
    address1: "17 Harbor Road",
    city: "Portland",
    postcode: "04101",
  });

  const updated = await call("tancrmUpdateContact", {
    id: person.id,
    revision: person.revision,
    name: person.name,
    email: person.email,
    status: person.status,
    address1: "18 Harbor Road",
    address2: "",
    city: "Portland",
    county: "",
    postcode: "",
    country: "",
  });
  expect(updated.status).toBe(200);

  const reopened = await call("tancrmGetContact", { id: person.id });
  expect(reopened.status).toBe(200);
  expect(await reopened.json()).toMatchObject({
    result: { id: person.id, address1: "18 Harbor Road", city: "Portland" },
  });

  const search = await call("tancrmSearchContacts", {
    query: "Harbor Road",
    offset: 0,
    limit: 25,
  });
  expect(search.status).toBe(200);
  expect(await search.json()).toMatchObject({ result: { items: [], hasMore: false } });

  const overLimit = await call("tancrmCreateContact", {
    name: "Too Long",
    email: "too-long-address@example.test",
    address1: "x".repeat(201),
  });
  expect(overLimit.status).toBe(400);
});

it("keeps a separate second address and revisioned site settings", async () => {
  const defaults = await call("tancrmGetContactAddressSettings", {});
  expect(defaults.status).toBe(200);
  expect(await defaults.json()).toEqual({
    result: { secondAddressEnabled: true, secondAddressLabel: "Second Address", revision: 0 },
  });

  const contenders = await Promise.all([
    call("tancrmUpdateContactAddressSettings", {
      secondAddressEnabled: true,
      secondAddressLabel: "Shipping",
      revision: 0,
    }),
    call("tancrmUpdateContactAddressSettings", {
      secondAddressEnabled: true,
      secondAddressLabel: "Delivery address",
      revision: 0,
    }),
  ]);
  expect(contenders.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409]);
  const currentResponse = await call("tancrmGetContactAddressSettings", {});
  expect(currentResponse.status).toBe(200);
  const current = z
    .object({
      result: z.object({
        secondAddressEnabled: z.boolean(),
        secondAddressLabel: z.string(),
        revision: z.int().positive(),
      }),
    })
    .parse(await currentResponse.json()).result;

  for (const label of ["", "x".repeat(81)]) {
    const invalid = await call("tancrmUpdateContactAddressSettings", {
      secondAddressEnabled: current.secondAddressEnabled,
      secondAddressLabel: label,
      revision: current.revision,
    });
    expect(invalid.status).toBe(400);
  }

  const disabled = await call("tancrmUpdateContactAddressSettings", {
    secondAddressEnabled: false,
    secondAddressLabel: "Shipping",
    revision: current.revision,
  });
  expect(disabled.status).toBe(200);
  const hiddenSettings = z
    .object({
      result: z.object({
        secondAddressEnabled: z.boolean(),
        secondAddressLabel: z.string(),
        revision: z.int().positive(),
      }),
    })
    .parse(await disabled.json()).result;
  expect(hiddenSettings).toMatchObject({
    secondAddressEnabled: false,
    secondAddressLabel: "Shipping",
  });

  const created = await call("tancrmCreateContact", {
    name: "Two Address Contact",
    email: "two-address@example.test",
    address1: "17 Harbor Road",
    city: "Portland",
    secondaryAddress1: "4 Market Street",
    secondaryCity: "Bath",
  });
  expect(created.status).toBe(200);
  const createdBody: unknown = await created.json();
  const id = z.object({ result: z.object({ id: z.uuid() }) }).parse(createdBody).result.id;
  const reenabled = await call("tancrmUpdateContactAddressSettings", {
    secondAddressEnabled: true,
    secondAddressLabel: "Billing",
    revision: hiddenSettings.revision,
  });
  expect(reenabled.status).toBe(200);
  const reopened = await call("tancrmGetContact", { id });
  expect(reopened.status).toBe(200);
  expect(await reopened.json()).toMatchObject({
    result: {
      address1: "17 Harbor Road",
      city: "Portland",
      secondaryAddress1: "4 Market Street",
      secondaryCity: "Bath",
    },
  });

  const stale = await call("tancrmUpdateContactAddressSettings", {
    secondAddressEnabled: false,
    secondAddressLabel: "Old label",
    revision: 0,
  });
  expect(stale.status).toBe(409);
  expect(await (await call("tancrmGetContactAddressSettings", {})).json()).toMatchObject({
    result: { secondAddressEnabled: true, secondAddressLabel: "Billing" },
  });
});

it("requires both CMS and CRM read grants for reads and all four grants for writes", async () => {
  const person = await create({
    name: "Grant Matrix Contact",
    email: "grant-matrix@example.test",
    address1: "9 Cedar Lane",
  });
  const settingsResponse = await call("tancrmGetContactAddressSettings", {});
  expect(settingsResponse.status).toBe(200);
  const settings = z
    .object({
      result: z.object({
        secondAddressEnabled: z.boolean(),
        secondAddressLabel: z.string(),
        revision: z.int(),
      }),
    })
    .parse(await settingsResponse.json()).result;
  let contactRevision = person.revision;
  let settingsRevision = settings.revision;

  for (const cmsRead of [0, 1]) {
    for (const cmsWrite of [0, 1]) {
      for (const crmRead of [0, 1]) {
        for (const crmWrite of [0, 1]) {
          const user = `matrix-${cmsRead}${cmsWrite}-${crmRead}${crmWrite}`;
          const canRead = cmsRead === 1 && crmRead === 1;
          const canWrite = canRead && cmsWrite === 1 && crmWrite === 1;
          const contactRead = await call("tancrmGetContact", { id: person.id }, user);
          const settingsRead = await call("tancrmGetContactAddressSettings", {}, user);
          if (canRead) {
            expect(contactRead.status).toBe(200);
            expect(settingsRead.status).toBe(200);
          } else {
            expect([401, 403]).toContain(contactRead.status);
            expect([401, 403]).toContain(settingsRead.status);
          }

          const contactUpdate = await call(
            "tancrmUpdateContact",
            {
              id: person.id,
              revision: contactRevision,
              name: person.name,
              email: person.email,
              status: person.status,
              address1: "9 Cedar Lane",
            },
            user,
          );
          const settingsUpdate = await call(
            "tancrmUpdateContactAddressSettings",
            {
              secondAddressEnabled: true,
              secondAddressLabel: "Second Address",
              revision: settingsRevision,
            },
            user,
          );
          if (canWrite) {
            expect(contactUpdate.status).toBe(200);
            expect(settingsUpdate.status).toBe(200);
            contactRevision++;
            settingsRevision++;
          } else {
            expect([401, 403]).toContain(contactUpdate.status);
            expect([401, 403]).toContain(settingsUpdate.status);
          }
        }
      }
    }
  }
});

it("preserves omitted address values, clears only explicit empties and rejects stale or private access", async () => {
  const person = await create({
    name: "Partial address update",
    email: "partial-address-update@example.test",
    address1: "17 Harbor Road",
    address2: "Suite 2",
    city: "Portland",
    county: "Cumberland",
    postcode: "04101",
    country: "US",
    secondaryAddress1: "4 Market Street",
    secondaryAddress2: "Flat 8",
    secondaryCity: "Bath",
    secondaryCounty: "Somerset",
    secondaryPostcode: "BA1 1AA",
    secondaryCountry: "GB",
  });
  const update = await call("tancrmUpdateContact", {
    id: person.id,
    revision: person.revision,
    name: person.name,
    email: person.email,
    status: person.status,
    address1: "18 Harbor Road",
  });
  expect(update.status).toBe(200);
  const afterPartial = z
    .object({ result: z.object({ id: z.uuid(), revision: z.int().positive() }).passthrough() })
    .parse(await update.json()).result;
  const preserved = await call("tancrmGetContact", { id: person.id });
  expect(await preserved.json()).toMatchObject({
    result: {
      id: person.id,
      address1: "18 Harbor Road",
      address2: "Suite 2",
      city: "Portland",
      county: "Cumberland",
      postcode: "04101",
      country: "US",
      secondaryAddress1: "4 Market Street",
      secondaryAddress2: "Flat 8",
      secondaryCity: "Bath",
      secondaryCounty: "Somerset",
      secondaryPostcode: "BA1 1AA",
      secondaryCountry: "GB",
    },
  });

  const clearOne = await call("tancrmUpdateContact", {
    id: person.id,
    revision: afterPartial.revision,
    name: person.name,
    email: person.email,
    status: person.status,
    address2: "",
  });
  expect(clearOne.status).toBe(200);
  const afterClear = z
    .object({ result: z.object({ id: z.uuid(), revision: z.int().positive() }).passthrough() })
    .parse(await clearOne.json()).result;
  const cleared = await call("tancrmGetContact", { id: person.id });
  expect(await cleared.json()).toMatchObject({
    result: {
      address1: "18 Harbor Road",
      address2: "",
      city: "Portland",
      secondaryAddress1: "4 Market Street",
    },
  });

  const stale = await call("tancrmUpdateContact", {
    id: person.id,
    revision: afterPartial.revision,
    name: person.name,
    email: person.email,
    status: person.status,
    secondaryCity: "Stale edit",
  });
  expect(stale.status).toBe(409);
  expect(await stale.text()).not.toContain("4 Market Street");
  expect(await (await call("tancrmGetContact", { id: person.id })).json()).toMatchObject({
    result: { address2: "", secondaryCity: "Bath", secondaryAddress1: "4 Market Street" },
  });

  const denied = await call(
    "tancrmUpdateContact",
    {
      id: person.id,
      revision: afterClear.revision,
      name: person.name,
      email: person.email,
      status: person.status,
      address1: "Denied",
    },
    "matrix-11-10",
  );
  expect([401, 403]).toContain(denied.status);
  expect(await denied.text()).not.toContain("18 Harbor Road");

  const genericContact = await genericRead("get", { collection: "tancrm_contact", id: person.id });
  const genericText = await genericContact.text();
  expect(genericText).not.toContain("18 Harbor Road");
  expect(genericText).not.toContain("4 Market Street");
  const genericList = await genericRead("list", { collection: "tancrm_contact" });
  const genericListText = await genericList.text();
  expect(genericListText).not.toContain("18 Harbor Road");
  expect(genericListText).not.toContain("4 Market Street");
  const genericSettings = await genericRead("get", {
    collection: "tancrm_contact_address_settings",
    id: "site-settings",
  });
  const genericSettingsText = await genericSettings.text();
  expect(genericSettingsText).not.toContain("Shipping");
  expect(genericSettingsText).not.toContain("Billing");
  const collectionNames = listCollectionsMeta().map(({ name }) => name);
  expect(collectionNames).not.toContain("tancrm_contact");
  expect(collectionNames).not.toContain("tancrm_contact_address_settings");
  const genericWriteResponse = await genericWrite({
    collection: "tancrm_contact",
    id: person.id,
    doc: { name: "Generic write", address1: "generic address leak" },
  });
  const genericWriteText = await genericWriteResponse.text();
  expect([400, 401, 403]).toContain(genericWriteResponse.status);
  expect(genericWriteText).not.toContain("generic address leak");

  const config = getCmsConfig();
  const priorWebhooks = config.webhooks;
  try {
    config.webhooks = [
      {
        url: "https://hooks.example.test/contact-addresses",
        events: ["document.created", "document.updated"],
        collections: ["tancrm_contact"],
      },
    ];
    const blockedByWebhook = await call("tancrmUpdateContact", {
      id: person.id,
      revision: afterClear.revision,
      name: person.name,
      email: person.email,
      status: person.status,
      address1: "would enter webhook",
    });
    expect(blockedByWebhook.status).toBe(501);
    expect(await blockedByWebhook.text()).not.toContain("would enter webhook");
  } finally {
    config.webhooks = priorWebhooks;
  }

  const storage = await getStorage();
  const audit = JSON.stringify(await storage.listAudit());
  const pending = JSON.stringify(await storage.listPending());
  expect(audit).not.toContain("18 Harbor Road");
  expect(audit).not.toContain("4 Market Street");
  expect(pending).not.toContain("18 Harbor Road");
  expect(pending).not.toContain("4 Market Street");
  for (const [field, maximum] of [
    ["address1", 200],
    ["address2", 200],
    ["city", 120],
    ["county", 120],
    ["postcode", 40],
    ["country", 120],
    ["secondaryAddress1", 200],
    ["secondaryAddress2", 200],
    ["secondaryCity", 120],
    ["secondaryCounty", 120],
    ["secondaryPostcode", 40],
    ["secondaryCountry", 120],
  ] as const) {
    const invalid = await call("tancrmCreateContact", {
      name: "Over limit " + field,
      email: `over-limit-${field}@example.test`,
      [field]: "x".repeat(maximum + 1),
    });
    expect(invalid.status).toBe(400);
  }
});
