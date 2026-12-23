import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getStorage } from "@tanstack/cms-core/server";
import { saveLeadForm, handleLeadFormRequest } from "../src/lead-forms.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const origin = "https://host.example.test";
function config(id: string, revision = 0, enabled = true) {
  return {
    id,
    revision,
    title: "Contact us",
    introduction: "Tell us about your enquiry",
    nameLabel: "Name",
    emailLabel: "Email",
    messageLabel: "Message",
    enabled,
  };
}
function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(origin + "/forms/submit", {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
function submission() {
  return {
    submissionKey: crypto.randomUUID(),
    name: "Example Visitor",
    email: "a@example.test",
    message: "Please contact me",
    website: "",
  };
}
async function form() {
  const id = crypto.randomUUID();
  await saveLeadForm("site-a", "staff", config(id));
  return { siteId: "site-a", formId: id, allowedOrigin: origin, allowSubmission: async () => true };
}
async function count() {
  return (
    await (await getStorage()).queryDocuments({ collections: ["tancrm_incoming"], limit: 100 })
  ).items.length;
}

it("accepts one private pending enquiry per submission and hides identity matches", async () => {
  const options = await form();
  const publicConfig = await handleLeadFormRequest(new Request(origin + "/forms/submit"), options);
  expect(publicConfig.status).toBe(200);
  expect(await publicConfig.json()).toMatchObject({ title: "Contact us", nameLabel: "Name" });
  const input = submission();
  const before = await count();
  const responses = await Promise.all([
    handleLeadFormRequest(request(input), options),
    handleLeadFormRequest(request(input), options),
  ]);
  for (const response of responses) {
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true });
  }
  expect(await count()).toBe(before + 1);
  expect(
    (await handleLeadFormRequest(request({ ...input, message: "Changed" }), options)).status,
  ).toBe(409);
  expect(await count()).toBe(before + 1);
  const pending = await fixture.call("tancrmListIncoming", {});
  expect(pending.status).toBe(200);
  expect(JSON.stringify(await pending.json())).toContain("Please contact me");
});

it("rejects spam, malformed, oversized, cross-origin and rate-limited requests without writes", async () => {
  const options = await form();
  const before = await count();
  for (const req of [
    request({ ...submission(), website: "bot" }),
    request({ ...submission(), ownerId: "staff" }),
    request({ ...submission(), email: "invalid" }),
    request({ ...submission(), message: "x".repeat(10_000) }),
    request(submission(), { origin: "https://evil.example" }),
    request(submission(), { "content-type": "text/plain" }),
  ]) {
    expect((await handleLeadFormRequest(req, options)).status).toBeGreaterThanOrEqual(400);
  }
  expect(
    (
      await handleLeadFormRequest(request(submission()), {
        ...options,
        allowSubmission: async () => false,
      })
    ).status,
  ).toBe(429);
  expect(
    (await handleLeadFormRequest(request(submission()), { ...options, siteId: "site-b" })).status,
  ).toBe(404);
  expect(await count()).toBe(before);
});

it("rejects disabled forms and stale staff edits", async () => {
  const options = await form();
  await saveLeadForm("site-a", "staff", config(options.formId, 1, false));
  await expect(saveLeadForm("site-a", "staff", config(options.formId, 1))).rejects.toThrow();
  const before = await count();
  expect((await handleLeadFormRequest(request(submission()), options)).status).toBe(404);
  expect(await count()).toBe(before);
});

it("rechecks enabled state atomically and permits review of earlier enquiries", async () => {
  const options = await form();
  const before = await count();
  const raced = await handleLeadFormRequest(request(submission()), {
    ...options,
    allowSubmission: async () => {
      await saveLeadForm("site-a", "staff", config(options.formId, 1, false));
      return true;
    },
  });
  expect(raced.status).toBe(404);
  expect(await count()).toBe(before);
  const active = await form();
  expect((await handleLeadFormRequest(request(submission()), active)).status).toBe(202);
  await saveLeadForm("site-a", "staff", config(active.formId, 1, false));
  const list = await fixture.call("tancrmListIncoming", {});
  const body = (await list.json()) as {
    result: { items: Array<{ id: string; instanceId: string }> };
  };
  const entry = body.result.items.find((item) => item.instanceId === active.formId)!;
  const result = await fixture.call("tancrmResolveIncoming", { id: entry.id, action: "dismiss" });
  expect(result.status).toBe(200);
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmListLeadForms", {})).status).toBe(200);
    expect((await fixture.call("tancrmSaveLeadForm", config(active.formId, 2))).status).toBe(403);
  } finally {
    fixture.grants.add("write");
  }
});
