import { expect, test } from "@playwright/test";
import { origin, signIn } from "./fixture.ts";

test("mounted enquiry workflow filters spam and deduplicates", async ({ context }) => {
  await signIn(context, "writer");
  const op = (name: string, data: object) =>
    context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, { headers: { origin }, data });
  const formId = crypto.randomUUID();
  const created = await op("SaveLeadForm", {
    id: formId,
    revision: 0,
    title: "Enquiry",
    introduction: "",
    nameLabel: "Name",
    emailLabel: "Email",
    messageLabel: "Message",
    enabled: true,
  });
  expect(created.status()).toBe(200);
  const url = origin + "/api/enquiry-workflow/" + formId;
  const body = {
    submissionKey: crypto.randomUUID(),
    name: "Visitor",
    email: "visitor@example.test",
    message: "Hello",
    website: "",
  };
  expect((await context.request.post(url, { headers: { origin }, data: body })).status()).toBe(202);
  expect((await context.request.post(url, { headers: { origin }, data: body })).status()).toBe(202);
  expect(
    (
      await context.request.post(url, { headers: { origin }, data: { ...body, website: "spam" } })
    ).status(),
  ).toBe(400);
  const incoming = (await (await op("ListIncoming", { limit: 100 })).json()).result.items;
  expect(incoming.filter((r: { instanceId: string }) => r.instanceId === formId)).toHaveLength(1);
});
