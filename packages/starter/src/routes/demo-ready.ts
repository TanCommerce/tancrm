import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/demo-ready")({
  server: {
    handlers: {
      GET: () =>
        import.meta.env.DEV && process.env.NODE_ENV !== "production"
          ? Response.json({ service: "tancrm-local-demo" })
          : new Response(null, { status: 404 }),
    },
  },
});
