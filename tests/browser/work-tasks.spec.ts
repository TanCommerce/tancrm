import { expect, test } from "@playwright/test";
import { save, signIn, checkPrivacy } from "./fixture.ts";

test("schedules, retries, edits and completes private work", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Task " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Task " + token) }).click();
  const tasks = page.getByRole("region", { name: "Work tasks" });
  await tasks.getByRole("button", { name: "Schedule task" }).click();
  await tasks.getByLabel("Task title").fill("Call " + token);
  await tasks.getByLabel("Staff assignee reference").fill("staff-a");
  let interrupted = false;
  await page.route("**/ops/tancrmSaveWorkTask", async (route) => {
    if (!interrupted) {
      interrupted = true;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await tasks.getByRole("button", { name: "Save task" }).press("Enter");
  await expect(tasks.getByRole("alert")).toContainText("uncertain");
  await tasks.getByRole("button", { name: "Retry same task" }).press("Enter");
  await expect(tasks.getByText(new RegExp("Call " + token))).toHaveCount(1);
  await tasks.getByRole("button", { name: "Edit task" }).click();
  await tasks.getByLabel("Task title").fill("Updated " + token);
  await tasks.getByRole("button", { name: "Save task" }).click();
  await expect(tasks.getByText(new RegExp("Updated " + token))).toBeVisible();
  await tasks.getByRole("button", { name: "Complete task" }).click();
  await expect(tasks.getByText(new RegExp("Updated " + token + ".*completed"))).toBeVisible();
  await tasks.getByLabel("Completion").selectOption("open");
  await expect(tasks.getByText(new RegExp("Updated " + token))).toHaveCount(0);
  await checkPrivacy(page, [email, "Updated " + token]);
});

test("readers cannot schedule and revocation clears task data", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Task reader " + token, email);
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Task reader " + token) }).click();
  const tasks = page.getByRole("region", { name: "Work tasks" });
  await expect(tasks).toBeVisible();
  await expect(tasks.getByRole("button", { name: "Schedule task" })).toHaveCount(0);
  await signIn(context, "submitter");
  await tasks.getByLabel("Completion").selectOption("open");
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(tasks).toHaveCount(0);
});
