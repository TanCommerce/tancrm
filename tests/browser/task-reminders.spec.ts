import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("schedules a private reminder and displays its pending status", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8),
    email = token + "@example.test";
  await save(context, "Reminder " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Reminder " + token) }).click();
  const tasks = page.getByRole("region", { name: "Work tasks" });
  await tasks.getByRole("button", { name: "Schedule task" }).click();
  await tasks.getByLabel("Task title").fill("Call " + token);
  await tasks.getByLabel("Staff assignee reference").fill("staff-a");
  await tasks.getByRole("button", { name: "Save task" }).click();
  await tasks.getByRole("button", { name: "Reminders" }).click();
  const reminders = tasks.getByRole("region", { name: "Task reminders" });
  await reminders.getByRole("button", { name: "Schedule reminder" }).press("Enter");
  await expect(reminders.getByText(/pending · revision 1/)).toBeVisible();
  await expect(reminders.getByRole("button", { name: "Schedule reminder" })).toHaveCount(0);
  await signIn(context, "submitter");
  await reminders.getByRole("button", { name: "Reload reminder status" }).click();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(reminders).toHaveCount(0);
});
