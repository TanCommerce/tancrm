import { expect, test } from "@playwright/test";
import { origin, signIn } from "./fixture.ts";

test("uses a verified client grant for profile updates and revocation", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  async function op(name: string, data: unknown) {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, {
      data,
      headers: { origin },
    });
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  }
  const contact = await op("CreateContact", {
    name: "Portal client",
    email: crypto.randomUUID() + "@example.test",
    status: "lead",
  });
  const grant = await op("CreatePortalGrant", {
    contactId: contact.id,
    principalRef: "portal:client-test",
  });
  await context.addCookies([
    {
      url: origin,
      name: "portal_session",
      value: process.env.TANCRM_TEST_SESSION + "." + grant.id,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  await page.goto("/client-portal");
  const portal = page.getByRole("region", { name: "Client portal" });
  await expect(portal.getByText("Portal client")).toBeVisible();
  await portal.getByRole("button", { name: "Edit profile" }).click();
  await portal.getByLabel("Name", { exact: true }).fill("Updated client");
  await portal.getByRole("button", { name: "Save profile" }).click();
  await expect(portal.getByText("Updated client")).toBeVisible();
  await portal.getByRole("button", { name: "proposals" }).click();
  await expect(portal.getByRole("heading", { name: "Proposals" })).toBeVisible();
  await op("RevokePortalGrant", { id: grant.id });
  await portal.getByRole("button", { name: "invoices" }).click();
  await expect(page.getByRole("alert")).toHaveText("Portal access is unavailable.");
  await expect(page.getByText("Updated client")).toHaveCount(0);
});
