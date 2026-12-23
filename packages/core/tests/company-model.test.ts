import { beforeAll, expect, it } from "vite-plus/test";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { listCollectionsMeta } from "@tanstack/cms-core/server";
import { tancrmDefinition } from "../src/definition.ts";
import * as companyModel from "../src/company-model.ts";

beforeAll(() => {
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
  });
});

const company = {
  id: "00000000-0000-4000-8000-000000000001",
  siteId: "site-a",
  name: "Northwind Ltd",
  status: "customer",
  email: "accounts@northwind.example",
  address1: "1 Harbour Road",
  address2: "Suite 4",
  city: "Lagos",
  county: "Lagos",
  postcode: "101001",
  country: "Nigeria",
  secondaryAddress1: "2 Market Street",
  secondaryAddress2: "Floor 3",
  secondaryCity: "Accra",
  secondaryCounty: "Greater Accra",
  secondaryPostcode: "00233",
  secondaryCountry: "Ghana",
  mainPhone: "+234 1 555 0100",
  secondaryPhone: "+233 30 555 0100",
  twitter: "northwind",
  linkedin: "northwind-ltd",
  facebook: "northwind.company",
  revision: 1,
  createdAt: "2026-12-21T19:00:00.000Z",
  updatedAt: "2026-12-21T19:00:00.000Z",
  createdBy: "staff-a",
  updatedBy: "staff-a",
};

const association = {
  id: "00000000-0000-4000-8000-000000000002",
  siteId: "site-a",
  contactId: "00000000-0000-4000-8000-000000000003",
  companyId: company.id,
  state: "active",
  revision: 1,
  createdAt: "2026-12-21T19:00:00.000Z",
  createdBy: "staff-a",
};

function schema(name: string) {
  return Reflect.get(companyModel, name) as
    | { safeParse: (value: unknown) => { success: boolean; data?: unknown } }
    | undefined;
}

it("registers company and association as private CMS system collections", () => {
  const collections = new Map(
    (tancrmDefinition.collections ?? []).map((item) => [item.name, item]),
  );
  for (const name of ["tancrm_company", "tancrm_company_association"]) {
    expect(collections.get(name)).toMatchObject({
      system: true,
      access: { read: [], write: [], create: [], update: [], publish: [], delete: [] },
    });
  }
  expect(listCollectionsMeta().map(({ name }) => name)).not.toContain("tancrm_company");
  expect(listCollectionsMeta().map(({ name }) => name)).not.toContain("tancrm_company_association");
});

it("validates all company profile fields without accepting unmodeled data", () => {
  const record = schema("companyRecordSchema");
  expect(record).toBeDefined();
  if (!record) {
    return;
  }

  expect(record.safeParse(company).success).toBe(true);
  expect(record.safeParse({ ...company, email: undefined }).success).toBe(true);
  expect(record.safeParse({ ...company, name: "  " }).success).toBe(false);
  expect(record.safeParse({ ...company, name: "n".repeat(201) }).success).toBe(false);
  expect(record.safeParse({ ...company, email: "broken" }).success).toBe(false);
  expect(record.safeParse({ ...company, status: "prospect" }).success).toBe(false);
  expect(record.safeParse({ ...company, address1: "x".repeat(201) }).success).toBe(false);
  expect(record.safeParse({ ...company, mainPhone: "x".repeat(61) }).success).toBe(false);
  expect(record.safeParse({ ...company, actor: "staff-b" }).success).toBe(false);
});

it("requires company removal time and actor together", () => {
  const record = schema("companyRecordSchema");
  expect(record).toBeDefined();
  if (!record) {
    return;
  }

  const deleted = {
    ...company,
    deletedAt: "2026-12-21T19:01:00.000Z",
    deletedBy: "staff-b",
  };
  expect(record.safeParse(deleted).success).toBe(true);
  expect(record.safeParse({ ...company, deletedAt: deleted.deletedAt }).success).toBe(false);
  expect(record.safeParse({ ...company, deletedBy: deleted.deletedBy }).success).toBe(false);
});

it("validates active and removed relationship attribution", () => {
  const record = schema("companyAssociationSchema");
  expect(record).toBeDefined();
  if (!record) {
    return;
  }

  expect(record.safeParse(association).success).toBe(true);
  expect(record.safeParse({ ...association, contactId: "not-a-uuid" }).success).toBe(false);
  expect(record.safeParse({ ...association, email: "person@example.test" }).success).toBe(false);
  expect(
    record.safeParse({
      ...association,
      state: "removed",
      removedAt: "2026-12-21T19:01:00.000Z",
      removedBy: "staff-b",
    }).success,
  ).toBe(true);
  expect(record.safeParse({ ...association, state: "removed" }).success).toBe(false);
  expect(record.safeParse({ ...association, removedBy: "staff-b" }).success).toBe(false);
});

it("bounds company search and relationship pagination inputs", () => {
  const search = schema("companySearchInput");
  const page = schema("relationshipPageInput");
  expect(search).toBeDefined();
  expect(page).toBeDefined();
  if (!search || !page) {
    return;
  }

  expect(search.safeParse({}).success).toBe(true);
  expect(
    search.safeParse({ query: "Northwind", status: "customer", offset: 0, limit: 25 }).success,
  ).toBe(true);
  expect(search.safeParse({ query: "x".repeat(161) }).success).toBe(false);
  expect(search.safeParse({ status: "unknown" }).success).toBe(false);
  expect(search.safeParse({ offset: -1 }).success).toBe(false);
  expect(search.safeParse({ limit: 101 }).success).toBe(false);
  expect(page.safeParse({}).success).toBe(true);
  expect(page.safeParse({ offset: 1_000_001 }).success).toBe(false);
  expect(page.safeParse({ limit: 0 }).success).toBe(false);
  expect(page.safeParse({ extra: true }).success).toBe(false);
});
