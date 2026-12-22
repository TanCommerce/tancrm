import { z } from "zod";
import { privateSystemCollection, sourceContextSchema } from "./incoming-model.ts";

export const migrationBindings = z
  .array(
    z.strictObject({
      id: z.uuid(),
      siteId: sourceContextSchema.shape.siteId,
      revision: z.int().positive(),
    }),
  )
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, {
    message: "Each legacy contact must have one owner.",
  });
export const migrationActor = z.string().trim().min(1).max(128);
export const migrationFingerprint = z.string().regex(/^[a-f0-9]{64}$/);
export const installationMigrationCollection = privateSystemCollection({
  name: "tancrm_installation_migration",
  label: "CRM installation migrations",
  titleField: "kind",
  fields: [
    { name: "kind", label: "Record kind", type: "text", access: { read: [], write: [] } },
    {
      name: "payload",
      label: "Private migration data",
      type: "json",
      access: { read: [], write: [] },
    },
  ],
});
