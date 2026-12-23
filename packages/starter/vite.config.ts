import { defineConfig } from "vite-plus";
import { tanstackCms } from "@tanstack/cms-ui-react/vite";
import { createRoutes } from "@tanstack/cms-ui-react/virtual-routes";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { index, route } from "@tanstack/virtual-file-routes";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { definition } from "./src/definition.ts";

export default defineConfig({
  plugins: [
    tanstackCms(),
    tailwindcss(),
    tanstackStart({
      router: {
        virtualRouteConfig: createRoutes(definition, {
          public: false,
          custom: [index("./index.tsx"), route("/api/demo-ready", "./demo-ready.ts")],
          admin: ["content"],
          api: ["apiV1"],
        }),
      },
    }),
    nitro(),
    react(),
  ],
  ssr: { noExternal: ["tancrm", "@tancrm/react"] },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
  },
});
