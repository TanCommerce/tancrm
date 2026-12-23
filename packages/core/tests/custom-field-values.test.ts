import { expect, it, afterAll, beforeAll } from "vite-plus/test";
import { validateCustomFieldValue } from "../src/custom-fields.ts";
import type { CustomFieldDefinition } from "../src/custom-field-model.ts";

const base = {
  key: "test_field",
  label: "Test field",
  visibility: "visible",
  state: "active",
  position: 0,
} as const;
function validate(type: CustomFieldDefinition["type"], value: unknown, options?: Array<string>) {
  return validateCustomFieldValue({ ...base, type, ...(options ? { options } : null) }, value);
}
it("validates each descriptive field type using the configured constraints", () => {
  expect(validate("text", "hello")).toBe("hello");
  expect(validate("textarea", "x".repeat(32_768))).toHaveLength(32_768);
  expect(validate("date", "2024-02-29")).toBe("2024-02-29");
  expect(validate("tel", " +123 ")).toBe("+123");
  expect(validate("email", " A@EXAMPLE.TEST ")).toBe("a@example.test");
  expect(validate("price", "123.4500")).toBe("123.4500");
  expect(validate("numberfloat", "-0.125")).toBe("-0.125");
  expect(validate("numberint", -42)).toBe(-42);
  expect(validate("select", "one", ["one", "two"])).toBe("one");
  expect(validate("radio", "two", ["one", "two"])).toBe("two");
  expect(validate("checkbox", ["two"], ["one", "two"])).toEqual(["two"]);
  for (const [type, value, options] of [
    ["text", "é".repeat(2049)],
    ["textarea", "x".repeat(32_769)],
    ["date", "2023-02-29"],
    ["tel", "x".repeat(65)],
    ["email", "invalid"],
    ["price", 12.5],
    ["numberfloat", "01.2"],
    ["numberfloat", "1.123456789"],
    ["numberint", 1.5],
    ["select", "other", ["one"]],
    ["radio", "other", ["one"]],
    ["checkbox", ["one", "one"], ["one"]],
  ] as const) {
    expect(() => validate(type, value, options ? [...options] : undefined)).toThrow();
  }
});

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { closeStore, getStorage, listCollectionsMeta, onCmsEvent } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { tancrmDefinition } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";
import { exportPublicCmsContent } from "../src/public-transfer.ts";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tancrm-values-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: {
      reader: ["content.read"],
      writer: ["content.read", "content.write"],
      noRead: ["content.write"],
    },
    auth: {
      getUser: ({ request }) => {
        const id = request.headers.get("x-user");
        if (id === "writer") {
          return { id, role: "admin" };
        }
        const matrix = id?.match(/^matrix-([01])([01])-([01])([01])$/);
        return matrix
          ? {
              id: id!,
              role: matrix[1] === "1" ? (matrix[2] === "1" ? "writer" : "reader") : "noRead",
            }
          : null;
      },
    },
    webhooks: [
      {
        url: "https://webhook.example.test/private-fields",
        events: ["document.created", "document.updated"],
        collections: ["tancrm_custom_field_configuration", "tancrm_custom_field_value"],
      },
    ],
    plugins: [
      tancrm({
        authorize: ({ userId, action }) =>
          userId === "writer" ||
          userId.match(/^matrix-([01])([01])-([01])([01])$/)?.[action === "read" ? 3 : 4] === "1",
        resolveSiteId: ({ request }) => request?.headers.get("x-site") ?? "site-a",
      }),
    ],
  });
});
afterAll(async () => {
  await closeStore();
  if (dir) {
    await rm(dir, { recursive: true, force: true });
  }
});
async function call(name: string, data: object, user = "writer", site = "site-a") {
  const origin = "https://host.example.test";
  const response = await createCmsApiHandler()(
    new Request(origin + "/api/cms/v1/ops/tancrm" + name, {
      method: "POST",
      headers: { origin, "content-type": "application/json", "x-user": user, "x-site": site },
      body: JSON.stringify(data),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as { result: Record<string, unknown> },
  };
}
it("saves values atomically with owner revisions and rejects stale or invalid changes", async () => {
  const fields = [
    { ...base, key: "category", type: "select", options: ["gold", "silver"] },
    {
      ...base,
      key: "serial",
      position: 1,
      type: "autonumber",
      autoNumber: { prefix: "C-", nextNumber: 1, suffix: "" },
    },
  ];
  expect(
    (await call("UpdateCustomFieldSettings", { objectType: "contact", revision: 0, fields }))
      .status,
  ).toBe(200);
  const created = await call("CreateContact", { name: "Example", email: "values@example.test" });
  expect(created.status).toBe(200);
  const owner = created.body.result as { id: string; revision: number };
  const input = {
    ownerType: "contact",
    ownerId: owner.id,
    ownerRevision: owner.revision,
    fields: [
      { key: "category", revision: 0, value: "gold" },
      { key: "serial", revision: 0 },
    ],
  };
  const saved = await call("UpdateCustomFieldValues", input);
  expect(saved.status).toBe(200);
  expect(saved.body.result).toMatchObject({
    ownerRevision: owner.revision + 1,
    fields: [
      { key: "category", value: "gold", revision: 1 },
      { key: "serial", value: "C-1", revision: 1 },
    ],
  });
  expect((await call("UpdateCustomFieldValues", input)).status).toBe(409);
  expect(
    (
      await call("UpdateCustomFieldValues", {
        ...input,
        ownerRevision: owner.revision + 1,
        fields: [{ key: "category", revision: 1, value: "invalid" }],
      })
    ).status,
  ).toBe(400);
  const read = await call("GetCustomFieldValues", { ownerType: "contact", ownerId: owner.id });
  expect(read.status).toBe(200);
  expect(read.body.result).toEqual(saved.body.result);
  expect(
    (await call("GetCustomFieldValues", { ownerType: "contact", ownerId: owner.id }, "visitor"))
      .status,
  ).not.toBe(200);
});

it("isolates owners and both address slots and rolls back values and counters on failure", async () => {
  const definition = { ...base, key: "address_code", type: "text" };
  const serial = {
    ...base,
    key: "address_serial",
    position: 1,
    type: "autonumber",
    autoNumber: { prefix: "A-", nextNumber: 1, suffix: "" },
  };
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "address",
        revision: 0,
        fields: [definition, serial],
      })
    ).status,
  ).toBe(200);
  const company = await call("CreateCompany", { name: "Address company" });
  expect(company.status).toBe(200);
  const owner = company.body.result as { id: string; revision: number };
  const input = {
    ownerType: "company",
    ownerId: owner.id,
    ownerRevision: owner.revision,
    fields: [
      { key: "address_code", addressSlot: "primary", revision: 0, value: "first" },
      { key: "address_serial", addressSlot: "primary", revision: 0 },
      { key: "address_serial", addressSlot: "secondary", revision: 0 },
      { key: "unknown", addressSlot: "secondary", revision: 0, value: "bad" },
    ],
  };
  expect((await call("UpdateCustomFieldValues", input)).status).toBe(400);
  expect(
    (await call("GetCustomFieldValues", { ownerType: "company", ownerId: owner.id })).body.result,
  ).toEqual({ ownerRevision: owner.revision, fields: [] });
  const good = await call("UpdateCustomFieldValues", {
    ...input,
    fields: input.fields.slice(0, 3),
  });
  expect(good.status).toBe(200);
  expect(good.body.result.fields).toEqual(
    expect.arrayContaining([
      { key: "address_serial", addressSlot: "primary", revision: 1, value: "A-1" },
      { key: "address_serial", addressSlot: "secondary", revision: 1, value: "A-2" },
    ]),
  );
  expect(
    (
      await call(
        "GetCustomFieldValues",
        { ownerType: "company", ownerId: owner.id },
        "writer",
        "site-b",
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await call(
        "UpdateCustomFieldValues",
        { ...input, ownerRevision: owner.revision + 1 },
        "writer",
        "site-b",
      )
    ).status,
  ).toBe(404);
  expect(
    (await call("GetCustomFieldValues", { ownerType: "quote", ownerId: owner.id })).status,
  ).not.toBe(200);
});

it("checks current grants before disclosing owner or field existence", async () => {
  const owner = await call("CreateContact", {
    name: "Permission owner",
    email: "permission@example.test",
  });
  const id = (owner.body.result as { id: string }).id;
  for (const cr of [0, 1]) {
    for (const cw of [0, 1]) {
      for (const rr of [0, 1]) {
        for (const rw of [0, 1]) {
          const user = `matrix-${cr}${cw}-${rr}${rw}`;
          const read = await call(
            "GetCustomFieldValues",
            { ownerType: "contact", ownerId: id },
            user,
          );
          expect(read.status === 200).toBe(Boolean(cr && rr));
          const write = await call(
            "UpdateCustomFieldValues",
            {
              ownerType: "contact",
              ownerId: id,
              ownerRevision: 1,
              fields: [{ key: "category", revision: 0, value: "gold" }],
            },
            user,
          );
          if (!(cr && cw && rr && rw)) {
            expect(write.status).toBe(403);
            expect(JSON.stringify(write.body)).not.toContain("gold");
          }
        }
      }
    }
  }
});

it("allocates distinct numbers for concurrent owners and rejects caller-supplied numbers", async () => {
  const serial = {
    ...base,
    key: "sequence",
    type: "autonumber",
    autoNumber: { prefix: "N-", nextNumber: 1, suffix: "" },
  };
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "company",
        revision: 0,
        fields: [serial],
      })
    ).status,
  ).toBe(200);
  const owners = await Promise.all(["One", "Two"].map((name) => call("CreateCompany", { name })));
  const inputs = owners.map(({ body }) => {
    const owner = body.result as { id: string; revision: number };
    return {
      ownerType: "company",
      ownerId: owner.id,
      ownerRevision: owner.revision,
      fields: [{ key: "sequence", revision: 0 }],
    };
  });
  expect(
    (
      await call("UpdateCustomFieldValues", {
        ...inputs[0],
        fields: [{ key: "sequence", revision: 0, value: "N-999" }],
      })
    ).status,
  ).toBe(400);
  const saved = await Promise.all(inputs.map((input) => call("UpdateCustomFieldValues", input)));
  expect(saved.map((r) => r.status)).toEqual([200, 200]);
  expect(
    saved.map((r) => (r.body.result.fields as Array<{ value: string }>)[0]?.value).sort(),
  ).toEqual(["N-1", "N-2"]);
});

it("commits contact and company profiles with their custom fields in one transaction", async () => {
  const failed = await call("CreateContact", {
    name: "Rollback contact",
    email: "rollback@example.test",
    customFields: [
      { key: "serial", revision: 0 },
      { key: "category", revision: 0, value: "invalid" },
    ],
  });
  expect(failed.status).toBe(400);
  const created = await call("CreateContact", {
    name: "Created together",
    email: "together@example.test",
    customFields: [
      { key: "serial", revision: 0 },
      { key: "category", revision: 0, value: "silver" },
    ],
  });
  expect(created.status).toBe(200);
  const owner = created.body.result as { id: string; revision: number };
  const values = await call("GetCustomFieldValues", { ownerType: "contact", ownerId: owner.id });
  expect(values.body.result.fields).toEqual(
    expect.arrayContaining([
      { key: "category", revision: 1, value: "silver" },
      expect.objectContaining({ key: "serial", revision: 1 }),
    ]),
  );
  const failedUpdate = await call("UpdateContact", {
    id: owner.id,
    revision: owner.revision,
    name: "Should roll back",
    email: "together@example.test",
    customFields: [{ key: "category", revision: 1, value: "invalid" }],
  });
  expect(failedUpdate.status).toBe(400);
  expect((await call("GetContact", { id: owner.id })).body.result).toMatchObject({
    name: "Created together",
    revision: owner.revision,
  });
  expect((await call("GetContact", { id: owner.id }, "writer", "site-b")).status).toBe(404);
  const company = await call("CreateCompany", {
    name: "Together company",
    customFields: [
      { key: "address_code", addressSlot: "secondary", revision: 0, value: "company address" },
    ],
  });
  expect(company.status).toBe(200);
  const companyId = (company.body.result as { id: string }).id;
  expect(
    (await call("GetCustomFieldValues", { ownerType: "company", ownerId: companyId })).body.result
      .fields,
  ).toEqual([
    { key: "address_code", addressSlot: "secondary", revision: 1, value: "company address" },
  ]);
});

it("clears a value without resetting its revision or reusing an auto number", async () => {
  const owner = (
    await call("CreateCompany", {
      name: "Clear field",
      customFields: [{ key: "address_code", addressSlot: "primary", revision: 0, value: "before" }],
    })
  ).body.result as { id: string; revision: number };
  const input = {
    ownerType: "company",
    ownerId: owner.id,
    ownerRevision: owner.revision,
    fields: [{ key: "address_code", addressSlot: "primary", revision: 1, value: null }],
  };
  const cleared = await call("UpdateCustomFieldValues", input);
  expect(cleared.status).toBe(200);
  expect(cleared.body.result.fields).toEqual([
    { key: "address_code", addressSlot: "primary", revision: 2, value: null },
  ]);
  expect(
    (await call("UpdateCustomFieldValues", { ...input, ownerRevision: owner.revision + 1 })).status,
  ).toBe(409);
});

it("keeps field values out of generic reads, events, revisions, audit and public transfer", async () => {
  const secret = "private-value-9f82c1";
  const storage = await getStorage();
  const events: Array<unknown> = [];
  const unsubscribe = onCmsEvent((event) => events.push(event));
  try {
    const saved = await call("CreateContact", {
      name: "Privacy owner",
      email: "privacy-fields@example.test",
      customFields: [{ key: "category", revision: 0, value: "gold" }],
    });
    expect(saved.status).toBe(200);
    const owner = saved.body.result as { id: string; revision: number };
    const existing = (await call("GetCustomFieldSettings", { objectType: "contact" })).body
      .result as { revision: number; fields: Array<object> };
    const config = await call("UpdateCustomFieldSettings", {
      objectType: "contact",
      revision: existing.revision,
      fields: [
        ...existing.fields,
        { ...base, key: "private_note", position: 2, type: "text", visibility: "hidden" },
      ],
    });
    expect(config.status).toBe(200);
    const update = await call("UpdateCustomFieldValues", {
      ownerType: "contact",
      ownerId: owner.id,
      ownerRevision: owner.revision,
      fields: [{ key: "private_note", revision: 0, value: secret }],
    });
    expect(update.status).toBe(200);
    const names = ["tancrm_custom_field_configuration", "tancrm_custom_field_value"];
    for (const name of names) {
      expect(listCollectionsMeta().map((c) => c.name)).not.toContain(name);
      for (const [op, input] of [
        ["getDocument", { collection: name, id: owner.id }],
        ["listDocumentSummaries", { collection: name, search: secret, offset: 0, limit: 50 }],
        ["list", { collection: name }],
      ] as const) {
        const url = new URL("/api/cms/v1/ops/" + op, "https://host.example.test");
        url.searchParams.set("input", JSON.stringify(input));
        const response = await createCmsApiHandler()(
          new Request(url, {
            headers: { origin: url.origin, "x-user": "writer", "x-cms-read-mode": "edit" },
          }),
        );
        expect(await response.text()).not.toContain(secret);
      }
      await expect(exportPublicCmsContent([name])).rejects.toThrow();
    }
    const rows = await storage.queryDocuments({
      collections: ["tancrm_custom_field_value"],
      where: [{ field: "ownerId", value: owner.id, scalar: true }],
    });
    for (const row of rows.items) {
      expect(await storage.listRevisions(row.collection, row.id)).toEqual([]);
    }
    expect(JSON.stringify(await storage.listAudit())).not.toContain(secret);
    expect(JSON.stringify(events)).not.toContain(secret);
    expect(
      JSON.stringify(await storage.claimEvents?.(new Date(Date.now() + 60_000).toISOString(), 100)),
    ).not.toContain(secret);
    expect(JSON.stringify(await exportPublicCmsContent([]))).not.toContain(secret);
  } finally {
    unsubscribe();
  }
});

it("binds an explicitly selected legacy contact once before allowing custom values", async () => {
  const { saveContact, bindLegacyContactToSite } = await import("../src/contacts.ts");
  const legacy = await saveContact(
    { name: "Legacy contact", email: "legacy-fields@example.test", status: "lead" },
    "migration",
  );
  expect(
    (await call("GetCustomFieldValues", { ownerType: "contact", ownerId: legacy.id })).status,
  ).toBe(404);
  const bound = await bindLegacyContactToSite("site-a", legacy.id, legacy.revision, "migration");
  expect(bound.revision).toBe(legacy.revision + 1);
  expect(
    (await call("GetCustomFieldValues", { ownerType: "contact", ownerId: legacy.id })).status,
  ).toBe(200);
  await expect(
    bindLegacyContactToSite("site-b", legacy.id, bound.revision, "migration"),
  ).rejects.toThrow();
  await expect(
    bindLegacyContactToSite("site-a", legacy.id, legacy.revision, "migration"),
  ).rejects.toThrow();
});

it("rejects auto-number collisions after formatting changes without consuming the counter", async () => {
  const current = (await call("GetCustomFieldSettings", { objectType: "company" })).body.result as {
    revision: number;
    fields: Array<object>;
  };
  const field = {
    ...base,
    key: "collision",
    position: 1,
    type: "autonumber",
    autoNumber: { prefix: "X-", nextNumber: 1, suffix: "2" },
  };
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "company",
        revision: current.revision,
        fields: [...current.fields, field],
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("CreateCompany", {
        name: "Number one",
        customFields: [{ key: "collision", revision: 0 }],
      })
    ).status,
  ).toBe(200);
  const settings = (await call("GetCustomFieldSettings", { objectType: "company" })).body
    .result as { revision: number; fields: Array<typeof field> };
  const fields = settings.fields.map((f) =>
    f.key === "collision" ? { ...f, autoNumber: { prefix: "X-1", nextNumber: 2, suffix: "" } } : f,
  );
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "company",
        revision: settings.revision,
        fields,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("CreateCompany", {
        name: "Collision",
        customFields: [{ key: "collision", revision: 0 }],
      })
    ).status,
  ).toBe(409);
  const after = (await call("GetCustomFieldSettings", { objectType: "company" })).body.result as {
    fields: Array<typeof field>;
  };
  expect(after.fields.find((f) => f.key === "collision")?.autoNumber.nextNumber).toBe(2);
});

it("retains values through retirement and rejects incompatible definition changes", async () => {
  const current = (await call("GetCustomFieldSettings", { objectType: "contact" })).body.result as {
    revision: number;
    fields: Array<{ key: string; type: string; state: string; options?: Array<string> }>;
  };
  const invalid = current.fields.map((f) =>
    f.key === "category" ? { ...f, options: ["silver"] } : f,
  );
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "contact",
        revision: current.revision,
        fields: invalid,
      })
    ).status,
  ).toBe(400);
  const retired = current.fields.map((f) =>
    f.key === "category" ? { ...f, state: "retired" } : f,
  );
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "contact",
        revision: current.revision,
        fields: retired,
      })
    ).status,
  ).toBe(200);
  const owner = (
    await call("CreateContact", { name: "Retired field", email: "retired-field@example.test" })
  ).body.result as { id: string; revision: number };
  expect(
    (
      await call("UpdateCustomFieldValues", {
        ownerType: "contact",
        ownerId: owner.id,
        ownerRevision: owner.revision,
        fields: [{ key: "category", revision: 0, value: "gold" }],
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "contact",
        revision: current.revision + 1,
        fields: current.fields,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("UpdateCustomFieldValues", {
        ownerType: "contact",
        ownerId: owner.id,
        ownerRevision: owner.revision,
        fields: [{ key: "category", revision: 0, value: "gold" }],
      })
    ).status,
  ).toBe(200);
});

it("validates every supported type through a record operation and rolls back malformed batches", async () => {
  const current = (await call("GetCustomFieldSettings", { objectType: "address" })).body.result as {
    revision: number;
    fields: Array<{ position: number }>;
  };
  const cases = [
    ["text", "short", 12],
    ["textarea", "long", 12],
    ["date", "2024-02-29", "2023-02-29"],
    ["select", "one", "other"],
    ["tel", "+123", "x".repeat(65)],
    ["price", "12.50", 12.5],
    ["numberfloat", "-0.25", "01.2"],
    ["numberint", 42, 1.5],
    ["email", "a@example.test", "invalid"],
    ["radio", "two", "other"],
    ["checkbox", ["one"], ["one", "one"]],
    ["autonumber", undefined, "forged"],
  ] as const;
  const position = Math.max(-1, ...current.fields.map((f) => f.position)) + 1;
  const defs = cases.map(([type], i) => ({
    ...base,
    key: "typed_" + type,
    type,
    position: position + i,
    ...(["select", "radio", "checkbox"].includes(type) ? { options: ["one", "two"] } : null),
    ...(type === "autonumber" ? { autoNumber: { prefix: "T-", nextNumber: 1, suffix: "" } } : null),
  }));
  expect(
    (
      await call("UpdateCustomFieldSettings", {
        objectType: "address",
        revision: current.revision,
        fields: [...current.fields, ...defs],
      })
    ).status,
  ).toBe(200);
  const created = await call("CreateCompany", {
    name: "Typed fields",
    customFields: cases.map(([type, value]) => ({
      key: "typed_" + type,
      addressSlot: "primary",
      revision: 0,
      ...(value !== undefined ? { value } : null),
    })),
  });
  expect(created.status).toBe(200);
  const owner = created.body.result as { id: string; revision: number };
  const read = await call("GetCustomFieldValues", { ownerType: "company", ownerId: owner.id });
  expect((read.body.result.fields as Array<unknown>).length).toBe(12);
  for (const [type, , invalid] of cases) {
    const rejected = await call("UpdateCustomFieldValues", {
      ownerType: "company",
      ownerId: owner.id,
      ownerRevision: owner.revision,
      fields: [{ key: "typed_" + type, addressSlot: "primary", revision: 1, value: invalid }],
    });
    expect(rejected.status).toBe(400);
  }
  expect(
    (await call("GetCustomFieldValues", { ownerType: "company", ownerId: owner.id })).body.result,
  ).toEqual(read.body.result);
});
