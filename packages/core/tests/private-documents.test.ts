import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { saveProposalDraft } from "../src/proposal-drafts.ts";
import { issueProposal } from "../src/proposal-issuance.ts";
import { getProposalPdf, renderProposalPdf } from "../src/private-documents.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
async function setup(content: string) {
  const contact = await saveContact(
    { name: "PDF client", email: crypto.randomUUID() + "@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const draft = await saveProposalDraft("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: contact.id,
    title: "Proposal",
    content,
    pricing: {
      currency: "USD",
      lines: [{ label: "Design", kind: "item", quantity: "1", unitMinor: 1000, taxBps: 0 }],
    },
  });
  return draft;
}
it("disables public generation by default and denies drafts and foreign sites", async () => {
  const draft = await setup("Scope");
  await expect(getProposalPdf("site-a", draft.id, { enabled: false })).rejects.toThrow();
  await expect(getProposalPdf("site-a", draft.id, { enabled: true })).rejects.toThrow();
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: draft.id,
    revision: draft.revision,
  });
  await expect(getProposalPdf("site-b", issued.id, { enabled: true })).rejects.toThrow();
  expect((await fixture.call("tancrmGetProposalPdf", { id: issued.id })).status).not.toBe(200);
  const pdf = await getProposalPdf("site-a", issued.id, { enabled: true });
  expect(pdf.filename).toBe(issued.number + ".pdf");
  expect(
    (await PDFDocument.load(Buffer.from(pdf.base64, "base64"))).getPageCount(),
  ).toBeGreaterThan(0);
});
it("paginates long documents and requires a font for unsupported characters", async () => {
  const draft = await setup("Résumé Ω " + "Scope line\n".repeat(850));
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: draft.id,
    revision: draft.revision,
  });
  await expect(renderProposalPdf(issued)).rejects.toThrow();
  const font = await readFile(new URL("./fixtures/fonts/Lato-Regular.ttf", import.meta.url));
  const bytes = await renderProposalPdf(issued, font);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  await expect(renderProposalPdf(issued, new Uint8Array([1, 2, 3]))).rejects.toThrow();
});
