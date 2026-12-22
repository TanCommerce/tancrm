import { expect, test } from "@playwright/test";
import { checkPrivacy, openEditor, save, signIn } from "./fixture.ts";

test("shows status and task business events once in the private timeline after reload", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Activity " + token, email);
  await openEditor(page, email);
  await page.getByLabel("Status", { exact: true }).selectOption("customer");
  await page.getByRole("button", { name: "Save contact" }).click();
  const tasks = page.getByRole("region", { name: "Work tasks" });
  await tasks.getByRole("button", { name: "Schedule task" }).click();
  await tasks.getByLabel("Task title").fill("Private task " + token);
  await tasks.getByLabel("Staff assignee reference").fill("staff-a");
  await tasks.getByRole("button", { name: "Save task" }).click();
  await tasks.getByRole("button", { name: "Complete task" }).click();
  await expect(tasks.getByText(/completed/)).toBeVisible();
  await page.reload();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Activity " + token) }).click();
  const timeline = page.getByRole("region", { name: "Contact timeline" });
  await expect(timeline.getByText("Contact created", { exact: true })).toHaveCount(1);
  await expect(timeline.getByText("Contact status changed", { exact: true })).toHaveCount(1);
  await expect(timeline.getByText("Task created", { exact: true })).toHaveCount(1);
  await expect(timeline.getByText("Task completed", { exact: true })).toHaveCount(1);
  await checkPrivacy(page, [email, "Private task " + token]);
});
