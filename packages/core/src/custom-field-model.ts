import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

const utf8 = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((s) => new TextEncoder().encode(s).length <= max);
const key = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const timestamp = z.iso.datetime({ offset: true });
export const customFieldObjectTypeSchema = z.enum([
  "contact",
  "company",
  "address",
  "quote",
  "invoice",
  "transaction",
]);
export const customFieldTypeSchema = z.enum([
  "text",
  "textarea",
  "date",
  "select",
  "tel",
  "price",
  "numberfloat",
  "numberint",
  "email",
  "radio",
  "checkbox",
  "autonumber",
]);
const autoNumberSchema = z.strictObject({
  prefix: z.string().regex(/^[A-Za-z0-9_-]{0,64}$/),
  nextNumber: z.int().min(1).max(Number.MAX_SAFE_INTEGER),
  suffix: z.string().regex(/^[A-Za-z0-9_-]{0,64}$/),
});
export const customFieldDefinitionSchema = z
  .strictObject({
    key,
    label: utf8(120),
    type: customFieldTypeSchema,
    options: z.array(utf8(128)).min(1).max(128).optional(),
    visibility: z.enum(["visible", "hidden"]),
    state: z.enum(["active", "retired"]),
    position: z.int().min(0).max(127),
    autoNumber: autoNumberSchema.optional(),
  })
  .superRefine((field, ctx) => {
    const choices = ["select", "radio", "checkbox"].includes(field.type);
    if (
      choices !== (field.options !== undefined) ||
      (field.options && new Set(field.options).size !== field.options.length)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Choice options must be distinct and match the field type.",
      });
    }
    if ((field.type === "autonumber") !== (field.autoNumber !== undefined)) {
      ctx.addIssue({ code: "custom", message: "Auto-number settings must match the field type." });
    }
  });
export const customFieldConfigurationSchema = z
  .strictObject({
    siteId: utf8(255),
    objectType: customFieldObjectTypeSchema,
    fields: z.array(customFieldDefinitionSchema),
    revision: z.int().nonnegative(),
    updatedAt: timestamp,
    updatedBy: utf8(128),
  })
  .superRefine((config, ctx) => {
    const active = config.fields.filter((field) => field.state === "active");
    if (
      active.length > 128 ||
      new Set(config.fields.map((f) => f.key)).size !== config.fields.length ||
      new Set(active.map((f) => f.position)).size !== active.length
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Field keys and active positions must be unique, with at most 128 active fields.",
      });
    }
  });
export const customFieldValueSchema = z
  .strictObject({
    siteId: utf8(255),
    objectType: customFieldObjectTypeSchema,
    ownerType: z.enum(["contact", "company", "quote", "invoice", "transaction"]),
    ownerId: z.uuid(),
    addressSlot: z.enum(["primary", "secondary"]).optional(),
    fieldKey: key,
    value: z.union([
      z.string().refine((s) => new TextEncoder().encode(s).length <= 32_768),
      z.int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
      z
        .array(utf8(128))
        .max(128)
        .refine((a) => new Set(a).size === a.length),
      z.null(),
    ]),
    revision: z.int().positive(),
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: utf8(128),
    updatedBy: utf8(128),
  })
  .superRefine((value, ctx) => {
    const valid =
      value.objectType === "address"
        ? ["contact", "company"].includes(value.ownerType) && value.addressSlot !== undefined
        : value.ownerType === value.objectType && value.addressSlot === undefined;
    if (!valid) {
      ctx.addIssue({ code: "custom", message: "Field family and owner must agree." });
    }
  });
export type CustomFieldDefinition = z.output<typeof customFieldDefinitionSchema>;
export type CustomFieldConfiguration = z.output<typeof customFieldConfigurationSchema>;
export type CustomFieldValue = z.output<typeof customFieldValueSchema>;
export type CustomFieldObjectType = z.output<typeof customFieldObjectTypeSchema>;

const access = { read: [], write: [] } as const;
const text = (name: string) => ({ name, label: name, type: "text" as const, access });
const date = (name: string) => ({ name, label: name, type: "datetime" as const, access });
export const customFieldConfigurationCollection = privateSystemCollection({
  name: "tancrm_custom_field_configuration",
  label: "CRM field configurations",
  titleField: "objectType",
  fields: [
    text("siteId"),
    text("objectType"),
    { name: "fields", label: "Fields", type: "json", access },
    { name: "revision", label: "Revision", type: "number", access },
    date("updatedAt"),
    text("updatedBy"),
  ],
});
export const customFieldValueCollection = privateSystemCollection({
  name: "tancrm_custom_field_value",
  label: "CRM field values",
  titleField: "fieldKey",
  fields: [
    text("siteId"),
    text("objectType"),
    text("ownerType"),
    text("ownerId"),
    text("addressSlot"),
    text("fieldKey"),
    { name: "value", label: "Value", type: "json", access },
    { name: "revision", label: "Revision", type: "number", access },
    date("createdAt"),
    date("updatedAt"),
    text("createdBy"),
    text("updatedBy"),
  ],
});
export const customFieldCollections = [
  customFieldConfigurationCollection,
  customFieldValueCollection,
] as const;
