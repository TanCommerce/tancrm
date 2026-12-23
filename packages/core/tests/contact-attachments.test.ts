import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { getStorage } from "@tanstack/cms-core/server";
import { saveContact } from "../src/contacts.ts";
import { previewContactMerge, confirmContactMerge } from "../src/contact-merging.ts";
import {
  getContactAttachment,
  listContactAttachments,
  uploadContactAttachment,
} from "../src/contact-attachments.ts";
import { exportPublicCmsContent } from "../src/public-transfer.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const encoded = (value: string) => btoa(value);

it("stores private files once and rejects mismatches, oversize and cross-site access", async () => {
  const contact = await saveContact(
    { name: "Attachment", email: "attachment@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const input = {
    contactId: contact.id,
    uploadKey: crypto.randomUUID(),
    filename: "note.txt",
    contentType: "text/plain",
    data: encoded("Private file"),
  };
  const file = await uploadContactAttachment("site-a", "staff", input);
  expect(await uploadContactAttachment("site-a", "staff", input)).toEqual(file);
  await expect(
    uploadContactAttachment("site-a", "staff", { ...input, data: encoded("Changed") }),
  ).rejects.toThrow();
  await expect(
    uploadContactAttachment("site-a", "staff", {
      ...input,
      uploadKey: crypto.randomUUID(),
      filename: "evil.html",
      contentType: "text/html",
      data: encoded("<script>alert(1)</script>"),
    }),
  ).rejects.toThrow();
  await expect(
    uploadContactAttachment("site-a", "staff", {
      ...input,
      uploadKey: crypto.randomUUID(),
      filename: "fake.png",
      contentType: "image/png",
    }),
  ).rejects.toThrow();
  await expect(
    uploadContactAttachment("site-a", "staff", {
      ...input,
      uploadKey: crypto.randomUUID(),
      filename: "../note.txt",
    }),
  ).rejects.toThrow();
  await expect(
    uploadContactAttachment("site-a", "staff", {
      ...input,
      uploadKey: crypto.randomUUID(),
      filename: "CON.txt",
    }),
  ).rejects.toThrow();
  await expect(
    uploadContactAttachment("site-a", "staff", {
      ...input,
      uploadKey: crypto.randomUUID(),
      data: "%%%=",
    }),
  ).rejects.toThrow();
  await expect(
    uploadContactAttachment("site-a", "staff", {
      ...input,
      uploadKey: crypto.randomUUID(),
      data: btoa("x".repeat(2 * 1024 * 1024 + 1)),
    }),
  ).rejects.toThrow();
  expect((await listContactAttachments("site-a", contact.id)).items).toEqual([file]);
  expect(await getContactAttachment("site-a", contact.id, file.id)).toMatchObject({
    ...file,
    data: input.data,
  });
  await expect(getContactAttachment("site-b", contact.id, file.id)).rejects.toThrow();
  await expect(exportPublicCmsContent(["tancrm_contact_attachment"])).rejects.toThrow();
});

it("keeps original file attribution through a contact merge", async () => {
  const a = await saveContact(
    { name: "Primary", email: "attachment-primary@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const b = await saveContact(
    { name: "Source", email: "attachment-source@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const file = await uploadContactAttachment("site-a", "staff", {
    contactId: b.id,
    uploadKey: crypto.randomUUID(),
    filename: "source.txt",
    contentType: "text/plain",
    data: encoded("Source"),
  });
  const preview = await previewContactMerge("site-a", { primaryId: a.id, secondaryId: b.id });
  await confirmContactMerge("site-a", "staff", {
    primaryId: a.id,
    secondaryId: b.id,
    primaryRevision: preview.primaryRevision,
    secondaryRevision: preview.secondaryRevision,
    previewHash: preview.previewHash,
  });
  expect((await listContactAttachments("site-a", a.id)).items).toMatchObject([
    { id: file.id, contactId: b.id },
  ]);
  expect((await getContactAttachment("site-a", a.id, file.id)).data).toBe(encoded("Source"));
  await expect(getContactAttachment("site-a", b.id, file.id)).rejects.toThrow();
});

it("accepts supported binary signatures and detects corrupted stored content", async () => {
  const contact = await saveContact(
    { name: "Binary", email: "attachment-binary@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=";
  const file = await uploadContactAttachment("site-a", "staff", {
    contactId: contact.id,
    uploadKey: crypto.randomUUID(),
    filename: "image.png",
    contentType: "image/png",
    data: png,
  });
  expect((await getContactAttachment("site-a", contact.id, file.id)).data).toBe(png);
  const storage = await getStorage();
  await storage.putDocument(
    {
      collection: "tancrm_contact_attachment_blob",
      id: file.id,
      updatedAt: new Date().toISOString(),
      doc: { siteId: "site-a", attachmentId: file.id, data: encoded("Corrupt") },
    },
    {
      published: false,
      locale: "en",
      slug: null,
      title: file.id,
      publishAt: null,
      unpublishAt: null,
      deletedAt: null,
    },
  );
  await expect(getContactAttachment("site-a", contact.id, file.id)).rejects.toThrow("integrity");
});

it("requires current grants and rolls back failed storage", async () => {
  const contact = await saveContact(
    { name: "Private", email: "attachment-private@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const input = {
    contactId: contact.id,
    uploadKey: crypto.randomUUID(),
    filename: "private.txt",
    contentType: "text/plain",
    data: encoded("Private"),
  };
  fixture.grants.delete("write");
  try {
    expect(
      (await fixture.call("tancrmListContactAttachments", { contactId: contact.id })).status,
    ).toBe(200);
    expect((await fixture.call("tancrmUploadContactAttachment", input)).status).toBe(403);
    fixture.grants.delete("read");
    expect(
      (await fixture.call("tancrmListContactAttachments", { contactId: contact.id })).status,
    ).toBe(403);
  } finally {
    fixture.grants.add("read");
    fixture.grants.add("write");
  }
  const storage = await getStorage();
  const transaction = storage.transaction.bind(storage);
  const mock = vi.spyOn(storage, "transaction").mockImplementation(async (fn) =>
    transaction(async (tx) => {
      const put = tx.putDocument.bind(tx);
      const fault = vi.spyOn(tx, "putDocument").mockImplementation(async (record, index) => {
        if (record.collection === "tancrm_contact_attachment_blob") {
          throw new Error("Storage failed");
        }
        return put(record, index);
      });
      try {
        return await fn(tx);
      } finally {
        fault.mockRestore();
      }
    }),
  );
  try {
    await expect(uploadContactAttachment("site-a", "staff", input)).rejects.toThrow(
      "Storage failed",
    );
  } finally {
    mock.mockRestore();
  }
  expect((await listContactAttachments("site-a", contact.id)).items).toEqual([]);
});
