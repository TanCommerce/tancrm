import { expect, test } from "@playwright/test";
import { origin, save, signIn } from "./fixture.ts";

test("staff record and review private donation status", async ({ page, context }) => {
  await signIn(context, "writer");
  const op = (name: string, data: object) =>
    context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, { headers: { origin }, data });
  const controls = async () => (await (await op("GetFeatureControls", {})).json()).result;
  const initial = await controls();
  expect(
    (
      await op("UpdateFeatureControls", {
        key: "givewp",
        enabled: true,
        revision: initial.revision,
      })
    ).status(),
  ).toBe(200);
  const token = crypto.randomUUID().slice(0, 8),
    email = token + "@example.test";
  try {
    await save(context, "Donor " + token, email);
    await page.goto("/staff/contacts");
    await page.getByRole("button", { name: "Donations" }).click();
    const section = page.getByRole("region", { name: "Donations" });
    await section.getByLabel("Find donor").fill(email);
    await section.getByRole("button", { name: "Search donors" }).click();
    await section
      .getByRole("combobox", { name: "Donor" })
      .selectOption({ label: "Donor " + token + " · " + email });
    await section.getByLabel("Donation reference").fill("donation-" + token);
    await section.getByLabel("Amount in minor units").fill("10000");
    await section.getByRole("button", { name: "Record donation event" }).click();
    await expect(section.getByRole("status")).toContainText("Donation event recorded");
    await section.getByRole("button", { name: "List donations" }).click();
    await expect(section.getByRole("listitem").filter({ hasText: "completed" })).toBeVisible();
    await section.getByRole("button", { name: "Status history" }).click();
    await expect(section.getByRole("region", { name: "Donation history" })).toContainText(
      "completed",
    );
  } finally {
    const current = await controls();
    await op("UpdateFeatureControls", {
      key: "givewp",
      enabled: false,
      revision: current.revision,
    });
  }
});
