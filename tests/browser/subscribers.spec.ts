import { expect, test } from "@playwright/test";
import { origin, save, signIn } from "./fixture.ts";

test("staff reconcile and export address-bound subscriber consent", async ({ page, context }) => {
  await signIn(context, "writer");
  const op = (name: string, data: object) =>
    context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, { headers: { origin }, data });
  const controls = async () => (await (await op("GetFeatureControls", {})).json()).result;
  const initial = await controls();
  expect(
    (
      await op("UpdateFeatureControls", {
        key: "mailpoet",
        enabled: true,
        revision: initial.revision,
      })
    ).status(),
  ).toBe(200);
  const token = crypto.randomUUID().slice(0, 8),
    email = token + "@example.test",
    purpose = "news-" + token;
  try {
    await save(context, "Subscriber " + token, email);
    await page.goto("/staff/contacts");
    await page.getByRole("button", { name: "Subscribers" }).click();
    const section = page.getByRole("region", { name: "Subscribers" });
    await section.getByLabel("Purpose").fill(purpose);
    await section.getByLabel("Find contact").fill(email);
    await section.getByRole("button", { name: "Search contacts" }).click();
    await section
      .getByRole("combobox", { name: "Contact", exact: true })
      .selectOption({ label: "Subscriber " + token + " · " + email });
    await section.getByLabel("Evidence reference").fill("proof-" + token);
    await section.getByLabel("I verified this consent evidence").check();
    await section.getByRole("button", { name: "Record consent" }).click();
    await expect(section.getByRole("status")).toContainText("Consent recorded");
    await section.getByRole("button", { name: "List subscribers" }).click();
    await expect(section.getByRole("region", { name: "Subscriber results" })).toContainText(email);
    const download = page.waitForEvent("download");
    await section.getByRole("button", { name: "Export subscribers" }).click();
    expect((await download).suggestedFilename()).toBe("tancrm-subscribers.csv");
    await section.getByRole("combobox", { name: "Decision" }).selectOption("withdrawn");
    await section.getByLabel("Evidence reference").fill("withdraw-" + token);
    await section.getByLabel("I verified this consent evidence").check();
    await section.getByRole("button", { name: "Record consent" }).click();
    await expect(section.getByRole("status")).toContainText("Consent recorded");
    await section.getByRole("button", { name: "List subscribers" }).click();
    await expect(section.getByRole("region", { name: "Subscriber results" })).toContainText(
      "0 eligible",
    );
  } finally {
    const current = await controls();
    await op("UpdateFeatureControls", {
      key: "mailpoet",
      enabled: false,
      revision: current.revision,
    });
  }
});
