import { tancrmDefinition } from "tancrm/definition";
import { defineCmsDefinition, definePluginDefinition } from "@tanstack/cms-core/definition";
import { route } from "@tanstack/virtual-file-routes";

const staff = definePluginDefinition({
  name: "tancrm-staff",
  adminNav: [
    { to: "/contacts", label: "Contacts" },
    { to: "/companies", label: "Companies" },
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
  collections: [],
  plugins: [tancrmDefinition, staff],
});
