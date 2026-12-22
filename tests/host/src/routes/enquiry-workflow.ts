import { createFileRoute } from "@tanstack/react-router";
import { handleEnquiryWorkflowRequest } from "tancrm/server";
import { fixtureSiteId } from "../incoming-fixtures.server.ts";

function run({ request, params }: { request: Request; params: { formId: string } }) {
  return handleEnquiryWorkflowRequest(request, {
    siteId: fixtureSiteId,
    formId: params.formId,
    allowedOrigin: "http://127.0.0.1:4179",
    allowSubmission: () => true,
  });
}
export const Route = createFileRoute("/api/enquiry-workflow/$formId")({
  server: { handlers: { GET: run, POST: run } },
});
