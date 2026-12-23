import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("uploads, retries and downloads a private attachment", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Attachment " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Attachment " + token) }).click();
  const section = page.getByRole("region", { name: "Contact attachments" });
  let interrupted = false;
  await page.route("**/ops/tancrmUploadContactAttachment", async (route) => {
    if (!interrupted) {
      interrupted = true;
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await section.getByLabel("Attachment file").setInputFiles({
    name: "private.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Private attachment " + token),
  });
  await section.getByRole("button", { name: "Upload attachment" }).press("Enter");
  await expect(section.getByRole("alert")).toContainText("uncertain");
  await section.getByRole("button", { name: "Retry same upload" }).press("Enter");
  const downloadButton = section.getByRole("button", { name: "Download private.txt" });
  await expect(downloadButton).toHaveCount(1);
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    downloadButton.press("Enter"),
  ]);
  expect(download.suggestedFilename()).toBe("private.txt");
  const stream = await download.createReadStream();
  const chunks: Array<Buffer> = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk));
  }
  expect(Buffer.concat(chunks).toString()).toBe("Private attachment " + token);
});

test("readers cannot upload and revoked access clears attachment controls", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Attachment reader " + token, email);
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp("Attachment reader " + token) }).click();
  const section = page.getByRole("region", { name: "Contact attachments" });
  await expect(section).toBeVisible();
  await expect(section.getByLabel("Attachment file")).toHaveCount(0);
  await signIn(context, "submitter");
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(section).toHaveCount(0);
});
