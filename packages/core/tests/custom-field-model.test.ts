import { beforeAll, expect, it } from "vite-plus/test";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { listCollectionsMeta } from "@tanstack/cms-core/server";
import { tancrmDefinition } from "../src/definition.ts";
import * as model from "../src/custom-field-model.ts";

beforeAll(() => {
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
  });
});

const field = {
  key: "customer_code",
  label: "Customer code",
  type: "text",
  visibility: "visible",
  state: "active",
  position: 0,
};
const configuration = {
  siteId: "site-a",
  objectType: "contact",
  fields: [field],
  revision: 1,
  updatedAt: "2026-12-21T17:00:00.000Z",
  updatedBy: "staff-a",
};
const value = {
  siteId: "site-a",
  objectType: "address",
  ownerType: "contact",
  ownerId: "00000000-0000-4000-8000-000000000001",
  addressSlot: "primary",
  fieldKey: "customer_code",
  value: "ABC",
  revision: 1,
  createdAt: "2026-12-21T17:00:00.000Z",
  updatedAt: "2026-12-21T17:00:00.000Z",
  createdBy: "staff-a",
  updatedBy: "staff-a",
};

it("registers private field collections outside generic CMS metadata", () => {
  const collections = new Map((tancrmDefinition.collections ?? []).map((c) => [c.name, c]));
  for (const name of ["tancrm_custom_field_configuration", "tancrm_custom_field_value"]) {
    expect(collections.get(name)).toMatchObject({
      system: true,
      access: { read: [], write: [], create: [], update: [], publish: [], delete: [] },
    });
    expect(listCollectionsMeta().map((c) => c.name)).not.toContain(name);
  }
});

it("validates configurations and preserves bounded, unique definitions", () => {
  const schema = model.customFieldConfigurationSchema;
  expect(schema.safeParse(configuration).success).toBe(true);
  for (const patch of [
    { siteId: "é".repeat(128) },
    { objectType: "unknown" },
    { fields: [field, field] },
    {
      fields: Array.from({ length: 129 }, (_, i) => ({
        ...field,
        key: "field" + i,
        position: i,
      })),
    },
    { revision: -1 },
    { updatedAt: "yesterday" },
    { updatedBy: "é".repeat(65) },
    { extra: true },
  ]) {
    expect(schema.safeParse({ ...configuration, ...patch }).success).toBe(false);
  }
});

it("validates field definitions and type-specific settings", () => {
  const schema = model.customFieldDefinitionSchema;
  expect(schema.safeParse(field).success).toBe(true);
  for (const patch of [
    { key: "Bad key" },
    { label: "é".repeat(61) },
    { type: "unknown" },
    { visibility: "public" },
    { state: "deleted" },
    { position: 128 },
    { type: "select", options: [] },
    { type: "radio", options: ["a", "a"] },
    { type: "text", options: ["a"] },
    { type: "autonumber", autoNumber: { prefix: "bad!", nextNumber: 1, suffix: "" } },
    { type: "autonumber", autoNumber: { prefix: "", nextNumber: 0, suffix: "" } },
    { type: "autonumber", autoNumber: { prefix: "", nextNumber: 1, suffix: "x".repeat(65) } },
    { unexpected: true },
  ]) {
    expect(schema.safeParse({ ...field, ...patch }).success).toBe(false);
  }
  expect(schema.safeParse({ ...field, type: "select", options: ["a", "b"] }).success).toBe(true);
  expect(
    schema.safeParse({
      ...field,
      type: "autonumber",
      autoNumber: { prefix: "C-", nextNumber: 1, suffix: "" },
    }).success,
  ).toBe(true);
});

it("validates private values and enforces owner and address relationships", () => {
  const schema = model.customFieldValueSchema;
  expect(schema.safeParse(value).success).toBe(true);
  for (const patch of [
    { siteId: "" },
    { objectType: "unknown" },
    { ownerType: "address" },
    { ownerId: "bad" },
    { addressSlot: undefined },
    { addressSlot: "third" },
    { fieldKey: "Bad key" },
    { value: { secret: true } },
    { revision: 0 },
    { createdAt: "bad" },
    { updatedAt: "bad" },
    { createdBy: "" },
    { updatedBy: "é".repeat(65) },
    { extra: true },
    { objectType: "company", ownerType: "contact", addressSlot: undefined },
    { objectType: "contact", ownerType: "contact", addressSlot: "primary" },
  ]) {
    expect(schema.safeParse({ ...value, ...patch }).success).toBe(false);
  }
  expect(
    schema.safeParse({
      ...value,
      objectType: "contact",
      ownerType: "contact",
      addressSlot: undefined,
    }).success,
  ).toBe(true);
});
