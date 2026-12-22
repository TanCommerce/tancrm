import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import {
  handleEnquiryWorkflowRequest,
  handleLeadFormRequest,
  saveLeadForm,
} from "../src/lead-forms.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { listIncoming } from "../src/incoming.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
it("captures one private enquiry, skips spam and respects the workflow switch", async () => {
  const siteId = "enquiry-site",
    formId = crypto.randomUUID(),
    origin = "https://example.test";
  await saveLeadForm(siteId, "staff", {
    id: formId,
    revision: 0,
    title: "Enquiry",
    introduction: "",
    nameLabel: "Name",
    emailLabel: "Email",
    messageLabel: "Message",
    enabled: true,
  });
  const host = { siteId, formId, allowedOrigin: origin, allowSubmission: () => true };
  const body = {
    submissionKey: crypto.randomUUID(),
    name: "Visitor",
    email: "visitor@example.test",
    message: "Hello",
    website: "",
  };
  const req = (data: object) =>
    new Request(origin + "/enquiry", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  expect((await handleEnquiryWorkflowRequest(req(body), host)).status).toBe(202);
  expect((await handleEnquiryWorkflowRequest(req(body), host)).status).toBe(202);
  expect(
    (
      await handleEnquiryWorkflowRequest(
        req({ ...body, submissionKey: crypto.randomUUID(), website: "spam" }),
        host,
      )
    ).status,
  ).toBe(400);
  expect((await listIncoming(siteId, { offset: 0, limit: 25 })).items).toHaveLength(1);
  await updateFeatureControls(siteId, "staff", {
    key: "jetpackforms",
    enabled: false,
    revision: 0,
  });
  expect((await handleEnquiryWorkflowRequest(req(body), host)).status).toBe(404);
  expect((await handleLeadFormRequest(new Request(origin + "/forms"), host)).status).toBe(200);
});
