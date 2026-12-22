import {
  defineCmsDefinition,
  defineCollection,
  definePluginDefinition,
} from "@tanstack/cms-core/definition";
import { route } from "@tanstack/virtual-file-routes";
import { tancrmDefinition } from "tancrm/definition";

const contacts = definePluginDefinition({
  name: "staff-contacts",
  adminNav: [
    { to: "/contacts", label: "Contacts" },
    { to: "/custom-fields", label: "CRM fields" },
  ],
  adminRoutes: [
    route("/contacts", "./contacts.tsx"),
    route("/companies", "./companies.tsx"),
    route("/custom-fields", "./custom-fields.tsx"),
  ],
});
export const definition = defineCmsDefinition({
  admin: { basePath: "/staff" },
  collections: [
    defineCollection({
      name: "article",
      label: "Articles",
      titleField: "title",
      fields: [{ name: "title", label: "Title", type: "text", required: true }],
    }),
  ],
  plugins: [tancrmDefinition, contacts],
});
