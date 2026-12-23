import { expect, test } from "@playwright/test";
import { save, signIn, checkPrivacy } from "./fixture.ts";

test("configures, places and reviews a lead form with safe submission retry", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8),
    email = token + "@example.test";
  await save(context, "Form contact " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Lead forms" }).click();
  const manager = page.getByRole("region", { name: "Lead forms" });
  await manager.getByRole("button", { name: "Create lead form" }).click();
  await manager.getByLabel("Form title").fill("Enquiry " + token);
  await manager.getByLabel("Introduction").fill("Tell us what you need");
  await manager.getByLabel("Enabled").check();
  await manager.getByRole("button", { name: "Save form" }).click();
  const idText = await manager
    .getByRole("listitem")
    .filter({ hasText: "Enquiry " + token })
    .getByText(/^Form ID:/)
    .textContent();
  const id = idText!.replace("Form ID: ", "");
  await page.goto("/lead-form/" + id);
  await expect(page.getByRole("heading", { name: "Enquiry " + token })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Visitor " + token);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Message", { exact: true }).fill("Please call " + token);
  let interrupted = false;
  await page.route("**/api/lead-forms/*", async (route) => {
    if (route.request().method() === "POST" && !interrupted) {
      interrupted = true;
      expect((await route.fetch()).status()).toBe(202);
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await page.getByRole("button", { name: "Send enquiry" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("could not be confirmed");
  await page.getByRole("button", { name: "Retry same submission" }).press("Enter");
  await expect(page.getByRole("status")).toContainText("received");
  await checkPrivacy(page, [email, "Please call " + token]);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Review incoming" }).click();
  const review = page.getByRole("region", { name: "Incoming review" });
  const entry = review.getByRole("listitem").filter({ hasText: "Please call " + token });
  await expect(entry).toHaveCount(1);
  await entry.getByRole("button", { name: "Review enquiry" }).click();
  const decision = review.getByRole("region", { name: "Review decision" });
  await decision.getByLabel("Find contact").fill(email);
  await decision.getByRole("button", { name: "Find" }).click();
  await decision.getByRole("radio", { name: new RegExp("Form contact " + token) }).check();
  await decision.getByRole("button", { name: "Link selected contact" }).click();
  await expect(entry).toHaveCount(0);
});
