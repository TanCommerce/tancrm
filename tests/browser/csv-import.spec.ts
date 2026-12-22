import { expect, test } from "@playwright/test";
import { save, signIn } from "./fixture.ts";

test("staff import, review and roll back a CSV source", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  await save(context, "Curated " + token, email);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Contact CSV" }).click();
  const csv = page.getByRole("region", { name: "Contact CSV" });
  await csv
    .getByLabel("CSV text")
    .fill(
      "id,name,email,status\n1,New " +
        token +
        ",new-" +
        email +
        ",lead\n2,Other," +
        email +
        ",lead",
    );
  const section = csv.getByRole("region", { name: "CSV import" });
  await section.getByLabel("Source name").fill("Source " + token);
  await section.getByLabel("Evidence reference").fill("audit-" + token);
  await section.getByLabel("I verified stable source keys").check();
  await section.getByRole("button", { name: "Register source" }).click();
  await expect(section.getByRole("status")).toContainText("Source registered");
  await section.getByRole("button", { name: "Import mapped CSV" }).click();
  await expect(section.getByRole("status")).toContainText("1 linked, 1 pending");
  await section.getByLabel("Search contacts").fill(email);
  await section.getByRole("button", { name: "Find contact" }).click();
  await section.getByLabel("Pending row").selectOption({ label: "2" });
  await section
    .getByRole("combobox", { name: "Contact", exact: true })
    .selectOption({ label: "Curated " + token + " · " + email });
  await section.getByLabel("I verified this source identity belongs to this contact").check();
  await section.getByRole("button", { name: "Link reviewed identity" }).click();
  await expect(section.getByRole("status")).toContainText("Reviewed identity linked");
  await section.getByLabel("Confirm source revocation").check();
  await section.getByRole("button", { name: "Disable source and revoke links" }).click();
  await expect(section.getByRole("status")).toContainText("2 links revoked");
});
