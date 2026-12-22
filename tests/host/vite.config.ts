import { defineConfig } from "vite-plus";
import { tanstackCms } from "@tanstack/cms-ui-react/vite";
import { createRoutes } from "@tanstack/cms-ui-react/virtual-routes";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { index, route } from "@tanstack/virtual-file-routes";
import { definition } from "./src/definition.ts";

export default defineConfig({
  plugins: [
    tanstackCms(),
    tailwindcss(),
    tanstackStart({
      router: {
        virtualRouteConfig: createRoutes(definition, {
          public: false,
          custom: [
            index("./index.tsx"),
            route("/api/client-portal", "./client-portal-api.ts"),
            route("/api/crm/$", "./crm-api.ts"),
            route("/api/store-sync/$connectionId", "./store-sync.ts"),
            route("/client-portal", "./client-portal-page.tsx"),
            route("/api/lead-forms/$formId", "./lead-form-api.ts"),
            route("/api/enquiry-workflow/$formId", "./enquiry-workflow.ts"),
            route("/api/mail-open-fixture", "./mail-open-fixture.ts"),
            route("/lead-form/$formId", "./lead-form-page.tsx"),
          ],
          admin: ["content"],
          api: ["apiV1"],
        }),
      },
    }),
    react(),
  ],
  ssr: { noExternal: ["tancrm"] },
});
