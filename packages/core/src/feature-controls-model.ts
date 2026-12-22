import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const bundledFeatures = [
  { key: "csvimporterlite", defaultEnabled: true },
  { key: "api", defaultEnabled: false },
  { key: "cal", defaultEnabled: true },
  { key: "quotebuilder", defaultEnabled: true },
  { key: "invbuilder", defaultEnabled: true },
  { key: "pdfinv", defaultEnabled: true },
  { key: "forms", defaultEnabled: true },
  { key: "transactions", defaultEnabled: true },
  { key: "b2bmode", defaultEnabled: true },
  { key: "jetpackforms", defaultEnabled: true },
  { key: "woo-sync", defaultEnabled: false },
  { key: "portal", defaultEnabled: true },
  { key: "mailpoet", defaultEnabled: false },
  { key: "givewp", defaultEnabled: false },
] as const;
export const featureKey = z.enum(bundledFeatures.map((feature) => feature.key));
export type FeatureKey = z.infer<typeof featureKey>;
// Register a feature here only once its native implementation and entry points are gated.
export const implementedFeatures: ReadonlySet<FeatureKey> = new Set([
  "api",
  "csvimporterlite",
  "cal",
  "quotebuilder",
  "invbuilder",
  "pdfinv",
  "transactions",
  "b2bmode",
  "forms",
  "givewp",
  "jetpackforms",
  "mailpoet",
  "portal",
  "woo-sync",
]);
export const featureControlsInput = z.strictObject({
  key: featureKey,
  enabled: z.boolean(),
  revision: z.int().nonnegative(),
});
export const featureControlsCollection = privateSystemCollection({
  name: "tancrm_feature_controls",
  label: "CRM feature controls",
  titleField: "siteId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access: { read: [], write: [] } },
    { name: "values", label: "Feature settings", type: "json", access: { read: [], write: [] } },
    { name: "updatedBy", label: "Updated by", type: "text", access: { read: [], write: [] } },
  ],
});
