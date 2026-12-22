import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { deleteContact } from "../src/contact-deletion.ts";
import { issueInvoice, getInvoice, listInvoices } from "../src/invoices.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const pricing = {
  currency: "USD",
  lines: [{ label: "Design", kind: "item", quantity: "1.5", unitMinor: 1000, taxBps: 1000 }],
};
async function setup() {
  const contact = await saveContact(
    { name: "Invoice client", email: crypto.randomUUID() + "@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  return { contact, input: { key: crypto.randomUUID(), contactId: contact.id, pricing } };
}
it("issues a numbered immutable invoice once and reconciles the calculated total", async () => {
  const { input, contact } = await setup();
  const [invoice, replay] = await Promise.all([
    issueInvoice("site-a", "staff", input),
    issueInvoice("site-a", "staff", input),
  ]);
  expect(replay).toEqual(invoice);
  expect(invoice).toMatchObject({
    contactId: contact.id,
    state: "issued",
    number: expect.stringMatching(/^I-[1-9]\d*$/),
    total: { totalMinor: 1650 },
  });
  expect(await getInvoice("site-a", invoice.id)).toEqual(invoice);
  expect((await listInvoices("site-a", contact.id)).items).toEqual([invoice]);
  await expect(issueInvoice("site-a", "other", input)).rejects.toThrow();
  await expect(
    issueInvoice("site-a", "staff", { ...input, pricing: { ...pricing, currency: "EUR" } }),
  ).rejects.toThrow();
});
it("rejects foreign contacts, supplied totals and invalid prices without consuming numbers", async () => {
  const first = await setup();
  const issued = await issueInvoice("site-a", "staff", first.input);
  const next = await setup();
  await expect(issueInvoice("site-b", "staff", next.input)).rejects.toThrow();
  await expect(issueInvoice("site-a", "staff", { ...next.input, total: 1 })).rejects.toThrow();
  await expect(
    issueInvoice("site-a", "staff", {
      ...next.input,
      pricing: { ...pricing, lines: [{ ...pricing.lines[0], unitMinor: -1 }] },
    }),
  ).rejects.toThrow();
  const second = await issueInvoice("site-a", "staff", next.input);
  expect(Number(second.number.slice(2))).toBe(Number(issued.number.slice(2)) + 1);
  await expect(getInvoice("site-b", issued.id)).rejects.toThrow();
  await deleteContact("site-a", "staff", { id: next.contact.id, revision: next.contact.revision });
  await expect(getInvoice("site-a", second.id)).rejects.toThrow();
  await expect(listInvoices("site-a", next.contact.id)).rejects.toThrow();
});
it("requires read and write grants for staff issuance", async () => {
  const { input } = await setup();
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmIssueInvoice", input)).status).toBe(403);
  } finally {
    fixture.grants.add("write");
  }
});
