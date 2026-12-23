import { createFileRoute } from "@tanstack/react-router";
import { handleLeadFormRequest } from "tancrm/server";
import { fixtureSiteId } from "../incoming-fixtures.server.ts";

// The test host has a fixed local origin and a bounded in-memory test limiter.
const attempts = new Map<string, number>();
function run({ request, params }: { request: Request; params: { formId: string } }) {
  return handleLeadFormRequest(request, {
    siteId: fixtureSiteId,
    formId: params.formId,
    allowedOrigin: "http://127.0.0.1:4179",
    allowSubmission: () => {
      const minute = Math.floor(Date.now() / 60_000);
      const key = params.formId + ":" + minute;
      if (attempts.size > 1000) {
        attempts.clear();
      }
      const count = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, count);
      return count <= 100;
    },
  });
}
export const Route = createFileRoute("/api/lead-forms/$formId")({
  server: { handlers: { GET: run, POST: run } },
});
