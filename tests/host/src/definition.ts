import {
  defineCmsDefinition,
  defineCollection,
  definePluginDefinition,
} from "@tanstack/cms-core/definition";
import { route } from "@tanstack/virtual-file-routes";
import { tancrmDefinition } from "tancrm/definition";

const contacts = definePluginDefinition({
  name: "staff-contacts",
  adminNav: [{ to: "/contacts", label: "Contacts" }],
  adminRoutes: [route("/contacts", "./contacts.tsx"), route("/companies", "./companies.tsx")],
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
