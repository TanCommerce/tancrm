import { verifyPackedNativeBundles } from "./consumer-native-bundles.mjs";
import { verifyPackedApi } from "./consumer-api.mjs";
import { verifyPackedStore } from "./consumer-store.mjs";
import { verifyPackedPortability } from "./consumer-portability.mjs";
import { verifyPackedIdentity } from "./consumer-identity.mjs";
import { verifyPackedWorkflows } from "./consumer-workflows.mjs";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve } from "node:path";

const check = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "@tanstack/cms-core" ||
      specifier === "@tanstack/cms-core/server" ||
      specifier.startsWith("@tanstack/cms-store-")
    ) {
      throw new Error("Server dependency in the definition import: " + specifier);
    }
    return nextResolve(specifier, context);
  },
});
const { tancrmDefinition } = await import("tancrm/definition");
check.deregister();
const server = await import("tancrm/server");
assert.equal(
  server.calculateInvoice({
    currency: "USD",
    lines: [{ label: "Service", kind: "item", quantity: "2", unitMinor: 125, taxBps: 1000 }],
  }).totalMinor,
  275,
);
assert.equal(typeof server.getCustomFieldConfiguration, "function");
assert.equal(typeof server.saveCustomFieldConfiguration, "function");
assert.equal(typeof server.bindLegacyContactToSite, "function");
assert.equal(typeof server.exportPublicCmsContent, "function");
assert.equal(typeof server.previewInstallationMigration, "function");
assert.equal(typeof server.applyInstallationMigration, "function");
assert.equal(typeof server.restoreInstallationMigration, "function");
const { tancrm } = await import("tancrm");
const { defineCmsDefinition } = await import("@tanstack/cms-core/definition");
const { defineCms } = await import("@tanstack/cms-core");
const { closeStore, getStorage } = await import("@tanstack/cms-core/server");
const { createPgliteStorage } = await import("@tanstack/cms-store-postgres/pglite");
const { createCmsApiHandler } = await import("@tanstack/cms-api/http");

let grants = new Set(["read", "write"]);
function setGrants(actions) {
  grants = new Set(actions);
}
function start(extended = false, siteId = "consumer-site") {
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    dataDir: resolve(".data"),
    storage: createPgliteStorage,
    blockTypes: [],
    auth: { getUser: () => ({ id: "local-test", role: "admin" }) },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) => userId === "local-test" && grants.has(action),
        resolveSiteId: () => siteId,
        resolveSourceState: ({ siteId, sourceId, instanceId }) =>
          siteId === "consumer-site" &&
          sourceId === "fixture-source" &&
          instanceId === "fixture-instance"
            ? "active"
            : "revoked",
        verifyIdentityProof: (request, scope) => {
          if (
            scope.siteId !== "consumer-site" ||
            request.headers.get("x-fixture-proof") !== "verified-subject-a"
          ) {
            throw new Error("Unverified fixture identity");
          }
          return {
            subject: "verified-subject-a",
            proofType: "fixture-proof",
            verifierId: "fixture-verifier",
            verifiedAt: "2026-12-21T17:00:00.000Z",
          };
        },
        resolvePortalPrincipalId: ({ principalRef }) =>
          principalRef === "fixture-principal" ? "fixture-principal-id" : undefined,
        resolveContactMailTransport: () => "packed-mail",
        allowEmailFreeContacts: true,
        ...(extended
          ? {
              enableDocumentPdf: true,
              resolvePortalPrincipalId: ({ principalRef }) =>
                principalRef === "client-1"
                  ? "packed-client-1"
                  : principalRef === "client-2"
                    ? "packed-client-2"
                    : undefined,
            }
          : null),
        resolveTaskAssigneeId: ({ assigneeRef }) =>
          assigneeRef === "staff-a" ? "host:staff-a" : undefined,
        resolveContactOwnerId: ({ ownerRef }) =>
          ownerRef === "staff-a" ? "host:staff-a" : undefined,
      }),
    ],
  });
}
async function requestOp(name, input, headers = {}) {
  const origin = "https://consumer.example.test";
  return createCmsApiHandler()(
    new Request(origin + "/api/cms/v1/ops/" + name, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(input),
    }),
  );
}
async function post(name, input, headers = {}) {
  const response = await requestOp(name, input, headers);
  assert.equal(response.status, 200, name);
  return (await response.json()).result;
}
try {
  start();
  const migration = await server.previewInstallationMigration([]);
  assert.equal(migration.count, 0);
  assert.equal(
    (
      await server.applyInstallationMigration({
        bindings: [],
        fingerprint: migration.fingerprint,
        actor: "local-test",
      })
    ).version,
    1,
  );
  assert.equal(
    (
      await server.restoreInstallationMigration({
        fingerprint: migration.fingerprint,
        actor: "local-test",
      })
    ).version,
    0,
  );
  // Reconstruct an unbound legacy contact in the isolated host database.
  // The normal create path supplies its valid document and revision history.
  const legacy = await post("tancrmCreateContact", {
    name: "Legacy upgrade fixture",
    email: "legacy-upgrade@consumer.example.test",
  });
  const storage = await getStorage();
  const legacyRecord = await storage.getDocument("tancrm_contact", legacy.id);
  assert.ok(legacyRecord);
  await storage.putDocument(
    {
      collection: "tancrm_contact",
      id: legacy.id,
      updatedAt: legacyRecord.updatedAt,
      doc: { ...legacyRecord.doc, siteId: "" },
    },
    {
      published: false,
      locale: legacyRecord.locale,
      slug: null,
      title: legacyRecord.title,
      publishAt: null,
      unpublishAt: null,
      deletedAt: null,
    },
  );
  const legacySearch = { query: legacy.email };
  assert.equal((await post("tancrmGetContact", { id: legacy.id })).revision, legacy.revision);
  await assert.rejects(server.previewInstallationMigration([]));
  const bindings = [{ id: legacy.id, siteId: "consumer-site", revision: legacy.revision }];
  const upgrade = await server.previewInstallationMigration(bindings);
  assert.equal(upgrade.count, 1);
  const upgradeInput = { bindings, fingerprint: upgrade.fingerprint, actor: "local-test" };
  assert.equal((await server.applyInstallationMigration(upgradeInput)).version, 1);
  assert.equal((await server.applyInstallationMigration(upgradeInput)).replayed, true);
  await closeStore();
  start();
  assert.equal(
    (await (await getStorage()).getDocument("tancrm_contact", legacy.id)).doc.siteId,
    "consumer-site",
  );
  const upgraded = await post("tancrmGetContact", { id: legacy.id });
  assert.equal(upgraded.email, legacy.email);
  assert.equal(upgraded.name, legacy.name);
  assert.equal(upgraded.revision, legacy.revision + 1);
  await closeStore();
  start(false, "another-consumer-site");
  assert.deepEqual((await post("tancrmSearchContacts", legacySearch)).items, []);
  await closeStore();
  start();
  assert.equal(
    (
      await server.restoreInstallationMigration({
        fingerprint: upgrade.fingerprint,
        actor: "local-test",
      })
    ).version,
    0,
  );
  assert.equal(
    (await (await getStorage()).getDocument("tancrm_contact", legacy.id)).doc.siteId,
    "",
  );

  const restored = await post("tancrmGetContact", { id: legacy.id });
  assert.equal(restored.name, legacy.name);
  assert.equal(restored.email, legacy.email);
  assert.ok(restored.revision > upgraded.revision);

  assert.deepEqual(await post("tancrmContactAccess", {}), {
    canWrite: true,
    portalGrantsAvailable: true,
    csvImportAvailable: true,
    contactCsvAvailable: true,
    contactListAvailable: true,
    emailFreeAllowed: true,
    canAssignOwner: true,
    customFieldsAvailable: true,
    contactMergeAvailable: true,
    contactTagsAvailable: true,
    contactTimelineAvailable: true,
    contactMailSuppressionAvailable: true,
    contactMailAvailable: true,
    contactMailConfigured: true,
    eventMailTemplatesAvailable: true,
    proposalTemplatesAvailable: true,
    proposalDraftsAvailable: true,
    proposalIssuanceAvailable: true,
    invoicesAvailable: true,
    reportsAvailable: true,
    receiptLedgerAvailable: true,
    contactAttachmentsAvailable: true,
    workTasksAvailable: true,
    leadFormsAvailable: true,
    incomingReviewAvailable: true,
    taskRemindersAvailable: true,

    contactSegmentsAvailable: true,
  });
  const proposalExample = await post("tancrmInitializeProposalTemplate", {});
  assert.equal((await post("tancrmInitializeProposalTemplate", {})).id, proposalExample.id);
  assert.equal(
    (await post("tancrmGetProposalTemplate", { id: proposalExample.id, revision: 1 })).revision,
    1,
  );
  const listPrefs = await post("tancrmGetContactListPreferences", {});
  assert.equal(listPrefs.revision, 0);
  const updatedPrefs = await post("tancrmUpdateContactListPreferences", {
    revision: 0,
    columns: ["name", "status"],
    sort: { field: "name", dir: "desc" },
  });
  assert.equal(updatedPrefs.revision, 1);
  const saved = await post("tancrmCreateContact", {
    name: "Test Contact",
    email: "consumer@example.test",
  });
  assert.equal(saved.status, "lead");
  const emptyA = await post("tancrmCreateContact", { name: "No email A" });
  const emptyB = await post("tancrmCreateContact", { name: "No email B", email: "" });
  assert.notEqual(emptyA.id, emptyB.id);
  assert.equal(emptyA.email, "");
  const assigned = await post("tancrmSetContactOwner", {
    id: saved.id,
    revision: saved.revision,
    ownerRef: "staff-a",
  });
  assert.equal(assigned.ownerId, "host:staff-a");
  const addressContact = await post("tancrmCreateContact", {
    name: "Packed Address Contact",
    email: "address-consumer@example.test",
    address1: "17 Harbor Road",
    address2: "Suite 2",
    city: "Portland",
    secondaryAddress1: "4 Market Street",
    secondaryCity: "Bath",
  });
  const defaultAddressSettings = await post("tancrmGetContactAddressSettings", {});
  assert.deepEqual(defaultAddressSettings, {
    secondAddressEnabled: true,
    secondAddressLabel: "Second Address",
    revision: 0,
  });
  const shippingSettings = await post("tancrmUpdateContactAddressSettings", {
    secondAddressEnabled: true,
    secondAddressLabel: "Shipping",
    revision: defaultAddressSettings.revision,
  });
  assert.equal(shippingSettings.secondAddressLabel, "Shipping");
  const partialAddressUpdate = await post("tancrmUpdateContact", {
    id: addressContact.id,
    revision: addressContact.revision,
    name: addressContact.name,
    email: addressContact.email,
    status: addressContact.status,
    address1: "18 Harbor Road",
  });
  assert.equal(partialAddressUpdate.address1, "18 Harbor Road");
  assert.equal(partialAddressUpdate.address2, "Suite 2");
  assert.equal(partialAddressUpdate.city, "Portland");
  assert.equal(partialAddressUpdate.secondaryAddress1, "4 Market Street");
  assert.equal(partialAddressUpdate.secondaryCity, "Bath");
  const clearedAddress = await post("tancrmUpdateContact", {
    id: addressContact.id,
    revision: partialAddressUpdate.revision,
    name: addressContact.name,
    email: addressContact.email,
    status: addressContact.status,
    address2: "",
  });
  assert.equal(clearedAddress.address2, "");
  assert.equal(clearedAddress.secondaryAddress1, "4 Market Street");
  await post("tancrmUpdateCustomFieldSettings", {
    objectType: "contact",
    revision: 0,
    fields: [
      {
        key: "packed_code",
        label: "Packed code",
        type: "text",
        visibility: "visible",
        state: "active",
        position: 0,
      },
    ],
  });
  const fieldContact = await post("tancrmCreateContact", {
    name: "Packed Fields",
    email: "fields@consumer.example.test",
    customFields: [{ key: "packed_code", revision: 0, value: "private packed value" }],
  });
  const fieldValues = await post("tancrmGetCustomFieldValues", {
    ownerType: "contact",
    ownerId: fieldContact.id,
  });
  assert.deepEqual(fieldValues.fields, [
    { key: "packed_code", revision: 1, value: "private packed value" },
  ]);
  const aliasContact = await post("tancrmCreateContact", {
    name: "Packed Alias",
    email: "alias-primary@consumer.example.test",
    aliases: ["alias-secondary@consumer.example.test"],
  });
  assert.deepEqual(aliasContact.aliases, ["alias-secondary@consumer.example.test"]);
  assert.deepEqual(
    (
      await post("tancrmSearchContacts", { query: "alias-secondary@consumer.example.test" })
    ).items.map((item) => item.id),
    [aliasContact.id],
  );
  const company = await post("tancrmCreateCompany", {
    name: "Packed Consumer Company",
    email: "company@consumer.example.test",
  });
  const initialFeatures = await post("tancrmGetFeatureControls", {});
  assert.equal(initialFeatures.features.length, 14);
  const disabledFeatures = await post("tancrmUpdateFeatureControls", {
    key: "b2bmode",
    enabled: false,
    revision: initialFeatures.revision,
  });
  assert.equal(
    disabledFeatures.features.find((feature) => feature.key === "b2bmode").enabled,
    false,
  );
  await post("tancrmUpdateFeatureControls", {
    key: "b2bmode",
    enabled: true,
    revision: disabledFeatures.revision,
  });
  assert.equal(company.status, "lead");
  assert.equal((await post("tancrmGetCompany", { id: company.id })).name, company.name);
  const companySearch = await post("tancrmSearchCompanies", {
    query: "Packed Consumer",
    limit: 10,
  });
  assert.deepEqual(
    companySearch.items.map((item) => item.id),
    [company.id],
  );
  const updatedCompany = await post("tancrmUpdateCompany", {
    id: company.id,
    revision: company.revision,
    city: "Lagos",
  });
  assert.equal(updatedCompany.city, "Lagos");
  assert.equal(updatedCompany.revision, company.revision + 1);
  const association = await post("tancrmAssociateCompany", {
    contactId: saved.id,
    companyId: company.id,
  });
  assert.equal(association.state, "active");
  assert.deepEqual(
    (await post("tancrmContactCompanies", { contactId: saved.id, limit: 10 })).items.map(
      (item) => item.companyId,
    ),
    [company.id],
  );
  assert.deepEqual(
    (await post("tancrmCompanyContacts", { companyId: company.id, limit: 10 })).items.map(
      (item) => item.contactId,
    ),
    [saved.id],
  );
  const removed = await post("tancrmRemoveCompany", {
    id: company.id,
    revision: updatedCompany.revision,
  });
  assert.equal(removed.deletedBy, "local-test");
  assert.equal(
    (await post("tancrmContactCompanies", { contactId: saved.id, limit: 10 })).items.length,
    0,
  );
  await closeStore();
  start();
  assert.equal((await post("tancrmGetContact", { id: emptyA.id })).email, "");
  assert.deepEqual(await post("tancrmGetContact", { id: saved.id }), assigned);
  assert.deepEqual(
    await post("tancrmGetCustomFieldValues", { ownerType: "contact", ownerId: fieldContact.id }),
    fieldValues,
  );
  const deleted = await post("tancrmDeleteContact", {
    id: fieldContact.id,
    revision: fieldContact.revision,
  });
  assert.equal(deleted.revision, fieldContact.revision + 1);
  const replacement = await post("tancrmCreateContact", {
    name: "Packed Replacement",
    email: "fields@consumer.example.test",
  });
  assert.notEqual(replacement.id, fieldContact.id);
  const mergePrimary = await post("tancrmCreateContact", {
    name: "Packed Merge Primary",
    email: "merge-primary@consumer.example.test",
  });
  const mergeSource = await post("tancrmCreateContact", {
    name: "Packed Merge Source",
    email: "merge-source@consumer.example.test",
    city: "Lagos",
  });
  const mergePreview = await post("tancrmPreviewContactMerge", {
    primaryId: mergePrimary.id,
    secondaryId: mergeSource.id,
  });
  const mergeInput = {
    primaryId: mergePrimary.id,
    secondaryId: mergeSource.id,
    primaryRevision: mergePreview.primaryRevision,
    secondaryRevision: mergePreview.secondaryRevision,
    previewHash: mergePreview.previewHash,
  };
  const merged = await post("tancrmConfirmContactMerge", mergeInput);
  assert.equal((await post("tancrmConfirmContactMerge", mergeInput)).replayed, true);
  await closeStore();
  start();
  assert.equal((await post("tancrmGetContact", { id: replacement.id })).email, replacement.email);
  assert.equal((await post("tancrmGetContact", { id: mergePrimary.id })).city, "Lagos");
  assert.equal(
    (await post("tancrmGetContactMergeReceipt", { secondaryId: mergeSource.id })).revision,
    merged.revision,
  );
  const statusSettings = await post("tancrmGetStatusSettings", {});
  await post("tancrmUpdateStatusSettings", { ...statusSettings, defaultStatus: "customer" });
  const defaulted = await post("tancrmCreateContact", {
    name: "Packed Default Status",
    email: "status-default@consumer.example.test",
  });
  const draftPricing = {
    currency: "USD",
    lines: [{ label: "Design", kind: "item", quantity: "2", unitMinor: 100, taxBps: 1000 }],
  };
  const draft = await post("tancrmSaveProposalDraft", {
    key: crypto.randomUUID(),
    contactId: defaulted.id,
    template: { id: proposalExample.id, revision: proposalExample.revision },
    pricing: draftPricing,
  });
  assert.equal(draft.total.totalMinor, 220);
  assert.equal((await post("tancrmGetProposalDraft", { id: draft.id })).revision, 1);

  assert.equal(defaulted.status, "customer");
  const tag = await post("tancrmSaveContactTag", { label: "Packed tag", revision: 0 });
  await post("tancrmSetContactTags", { contactId: defaulted.id, revision: 0, tagIds: [tag.id] });
  await post("tancrmSaveContactTag", {
    id: tag.id,
    label: "Renamed packed tag",
    revision: tag.revision,
  });
  const note = await post("tancrmCreateContactNote", {
    contactId: defaulted.id,
    noteKey: crypto.randomUUID(),
    body: "Packed internal note",
  });
  const attachment = await post("tancrmUploadContactAttachment", {
    contactId: defaulted.id,
    uploadKey: crypto.randomUUID(),
    filename: "packed.txt",
    contentType: "text/plain",
    data: Buffer.from("Packed private file").toString("base64"),
  });

  const preference = await post("tancrmGetContactMailSuppression", { contactId: defaulted.id });
  await post("tancrmSetContactMailSuppression", {
    contactId: defaulted.id,
    suppressed: true,
    eventKey: crypto.randomUUID(),
    evidenceRef: "packed:evidence",
    version: preference.version,
    reviewedInherited: [],
  });
  assert.equal(
    (await server.getContactMailSuppression("consumer-site", { contactId: defaulted.id }))
      .suppressed,
    true,
  );
  const templates = await post("tancrmListEventMailTemplates", {});
  assert.equal(templates.items.find((item) => item.event === "contact-message").revision, 0);
  await post("tancrmSaveEventMailTemplate", {
    event: "contact-message",
    revision: 0,
    template: {
      subject: "Hello {{contact.name}}",
      body: "{{message.content}}",
    },
  });
  const mailContact = await post("tancrmCreateContact", {
    name: "Packed mail",
    email: "mail@consumer.example.test",
  });
  const queued = await post("tancrmScheduleContactMail", {
    contactId: mailContact.id,
    contactRevision: mailContact.revision,
    requestKey: crypto.randomUUID(),
    kind: "transactional",
    purpose: "service-update",
    subject: "Update",
    body: "Private",
  });
  const templated = await post("tancrmScheduleTemplatedContactMail", {
    contactId: mailContact.id,
    contactRevision: mailContact.revision,
    requestKey: crypto.randomUUID(),
    kind: "transactional",
    purpose: "service-update",
    templateRevision: 1,
    content: "Packed content",
  });
  assert.equal(templated.subject, "Hello Packed mail");
  const mailReceipts = new Map();
  await server.processContactMail({
    siteId: "consumer-site",
    transportId: "packed-mail",
    authorizeSender: async () => true,
    provider: {
      lookup: async ({ effectKey }) =>
        mailReceipts.has(effectKey)
          ? { state: "accepted", receipt: mailReceipts.get(effectKey) }
          : { state: "absent" },
      send: async ({ effectKey }) => {
        const receipt = "packed:" + effectKey;
        mailReceipts.set(effectKey, receipt);
        return { state: "accepted", receipt };
      },
    },
  });
  assert.equal(
    (await post("tancrmListContactMail", { contactId: mailContact.id })).items.find(
      (item) => item.id === queued.id,
    )?.id,
    queued.id,
  );
  assert.equal(mailReceipts.size, 2);
  await server.recordVerifiedContactMailOpen(
    new Request("https://consumer.example.test/open", { method: "POST" }),
    { siteId: "consumer-site", transportId: "packed-mail" },
    {
      authorize: () => true,
      verify: () => ({
        eventKey: "packed:open",
        receipt: mailReceipts.get("tancrm:contact-mail:" + queued.id),
        observedAt: new Date().toISOString(),
        evidenceRef: "packed:evidence",
      }),
    },
  );
  assert.equal(
    (await post("tancrmListContactMail", { contactId: mailContact.id })).items.find(
      (item) => item.id === queued.id,
    ).openObservations,
    1,
  );
  const workTask = await post("tancrmSaveWorkTask", {
    taskKey: crypto.randomUUID(),
    target: { type: "contact", id: defaulted.id },
    title: "Packed task",
    description: "",
    startsAt: "2026-11-01T06:30:00.000Z",
    endsAt: "2026-11-01T07:00:00.000Z",
    timeZone: "America/New_York",
    assigneeRef: "staff-a",
  });
  const reminder = await post("tancrmScheduleTaskReminder", {
    taskId: workTask.id,
    taskRevision: 1,
    dueAt: "2026-11-01T06:00:00.000Z",
  });
  const leadForm = await post("tancrmSaveLeadForm", {
    id: crypto.randomUUID(),
    revision: 0,
    title: "Packed form",
    introduction: "",
    nameLabel: "Name",
    emailLabel: "Email",
    messageLabel: "Message",
    enabled: true,
  });
  const submission = {
    submissionKey: crypto.randomUUID(),
    name: "Packed visitor",
    email: "form@consumer.example.test",
    message: "Packed enquiry",
    website: "",
  };
  const formRequest = () =>
    new Request("https://consumer.example.test/form", {
      method: "POST",
      headers: { origin: "https://consumer.example.test", "content-type": "application/json" },
      body: JSON.stringify(submission),
    });
  const formHost = {
    siteId: "consumer-site",
    formId: leadForm.id,
    allowedOrigin: "https://consumer.example.test",
    allowSubmission: async () => true,
  };
  assert.equal((await server.handleLeadFormRequest(formRequest(), formHost)).status, 202);
  assert.equal((await server.handleLeadFormRequest(formRequest(), formHost)).status, 202);
  const segmentDefinition = {
    mode: "all",
    conditions: [{ field: "email", operator: "equal", value: defaulted.email }],
  };
  const segment = await post("tancrmSaveSegment", {
    ...segmentDefinition,
    name: "Packed segment",
    revision: 0,
  });
  assert.equal(
    (await post("tancrmPreviewSegment", { definition: segmentDefinition })).items[0].id,
    defaulted.id,
  );
  await closeStore();
  start();
  assert.equal((await post("tancrmGetStatusSettings", {})).defaultStatus, "customer");
  assert.equal((await post("tancrmGetContact", { id: defaulted.id })).status, "customer");
  assert.equal(
    (await post("tancrmGetContactTags", { id: defaulted.id })).tags[0].label,
    "Renamed packed tag",
  );
  const businessTimeline = await post("tancrmGetContactTimeline", { contactId: defaulted.id });
  assert.ok(
    businessTimeline.items.some(
      (item) => item.kind === "business" && item.eventType === "contact-created",
    ),
  );
  assert.equal(businessTimeline.items.find((item) => item.id === note.id)?.id, note.id);
  assert.equal(
    (await post("tancrmGetContactAttachment", { contactId: defaulted.id, id: attachment.id })).data,
    Buffer.from("Packed private file").toString("base64"),
  );

  assert.equal(
    (
      await post("tancrmListWorkTasks", {
        from: "2026-11-01T04:00:00.000Z",
        to: "2026-11-02T05:00:00.000Z",
      })
    ).items[0].id,
    workTask.id,
  );
  const receipts = new Map();
  await server.processDueTaskReminders({
    siteId: "consumer-site",
    now: "2026-11-01T06:10:00.000Z",
    provider: {
      authorizeRecipient: async () => true,
      lookup: async ({ effectKey }) =>
        receipts.has(effectKey)
          ? { state: "accepted", receipt: receipts.get(effectKey) }
          : { state: "absent" },
      send: async ({ effectKey }) => {
        receipts.set(effectKey, "packed-receipt");
        return { state: "accepted", receipt: "packed-receipt" };
      },
    },
  });
  const status = (await post("tancrmListTaskReminders", { taskId: workTask.id })).items[0];
  assert.equal(status.id, reminder.id);
  assert.equal(status.state, "accepted");
  assert.equal(
    (await post("tancrmCompleteWorkTask", { id: workTask.id, revision: 1 })).state,
    "completed",
  );
  const pendingForm = (await post("tancrmListIncoming", { offset: 0, limit: 25 })).items.filter(
    (item) => item.instanceId === leadForm.id,
  );
  assert.equal(pendingForm.length, 1);
  await post("tancrmResolveIncoming", { id: pendingForm[0].id, action: "dismiss" });
  assert.equal((await post("tancrmGetSegment", { id: segment.id })).name, "Packed segment");
  const refreshedSegment = await post("tancrmPreviewSavedSegment", { id: segment.id });
  assert.equal(refreshedSegment.segmentRevision, segment.revision);
  assert.equal(refreshedSegment.total, 1);
  await closeStore();
  start(true);
  await verifyPackedWorkflows({ post, server });
  await verifyPackedApi({ post, server });
  await closeStore();
  start();
  await verifyPackedIdentity({
    post,
    requestOp,
    server,
    setGrants,
    restart: async () => {
      await closeStore();
      start();
    },
  });
  await verifyPackedPortability({
    post,
    requestOp,
    setGrants,
    restart: async () => {
      await closeStore();
      start();
    },
  });
  await verifyPackedNativeBundles({ post, requestOp, server, setGrants });
  await verifyPackedStore({
    post,
    requestOp,
    server,
    setGrants,
    restart: async () => {
      await closeStore();
      start();
    },
  });
} finally {
  await closeStore();
}
