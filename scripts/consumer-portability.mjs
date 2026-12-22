import assert from "node:assert/strict";

// Exercise the installed package through the host's authenticated operation boundary.
export async function verifyPackedPortability({ post, requestOp, restart, setGrants }) {
  const existing = await post("tancrmCreateContact", {
    name: "Curated portability contact",
    email: "curated-portability@consumer.example.test",
  });
  const mapping = { name: "Name", email: "Email" };
  const preflight = await post("tancrmPreflightCsv", {
    csv: 'Name,Email\n"Quoted, Name",valid-portability@example.test\nInvalid,not-an-email',
    mapping,
  });
  assert.deepEqual(preflight.rows[0].values, {
    name: "Quoted, Name",
    email: "valid-portability@example.test",
  });
  assert.deepEqual(preflight.rows[0].errors, []);
  assert.ok(preflight.rows[1].errors.includes("Invalid email."));
  const source = await post("tancrmCreateCsvSource", {
    name: "Packed migration",
    evidence: "fixture:csv-attestation",
    attest: true,
  });
  const rows = [
    "new,=formula,new-portability@consumer.example.test",
    "existing,Other,curated-portability@consumer.example.test",
    ...Array.from(
      { length: 23 },
      (_, i) => `duplicate,Duplicate ${i},duplicate${i}@consumer.example.test`,
    ),
    "last,Last portability,last-portability@consumer.example.test",
  ];
  const input = {
    sourceId: source.id,
    keyHeader: "Key",
    mapping,
    csv: ["Key,Name,Email", ...rows].join("\n"),
  };
  const first = await post("tancrmImportCsvBatch", input);
  assert.equal(first.nextOffset, 25);
  assert.deepEqual(
    first.items.slice(0, 2).map((r) => r.state),
    ["linked", "pending"],
  );
  assert.ok(first.items.slice(2).every((r) => r.state === "invalid"));
  await restart();
  const replay = await post("tancrmImportCsvBatch", input);
  assert.equal(replay.items[0].id, first.items[0].id);
  assert.equal(replay.items[0].replayed, true);
  assert.equal(replay.items[1].id, first.items[1].id);
  const last = await post("tancrmImportCsvBatch", { ...input, offset: 25 });
  assert.equal(last.nextOffset, null);
  assert.equal(last.items[0].state, "linked");
  const pending = (await post("tancrmListCsvRows", { sourceId: source.id })).find(
    (r) => r.key === "existing",
  );
  assert.ok(pending);
  setGrants(["read"]);
  try {
    assert.equal(
      (
        await requestOp("tancrmResolveCsvRow", {
          sourceId: source.id,
          rowId: pending.id,
          contactId: existing.id,
          attest: true,
        })
      ).status,
      403,
    );
  } finally {
    setGrants(["read", "write"]);
  }
  const resolved = await post("tancrmResolveCsvRow", {
    sourceId: source.id,
    rowId: pending.id,
    contactId: existing.id,
    attest: true,
  });
  assert.equal(resolved.state, "linked");
  const segment = await post("tancrmSaveSegment", {
    name: "Packed formula",
    revision: 0,
    mode: "all",
    conditions: [{ field: "name", operator: "equal", value: "=formula" }],
  });
  const exported = await post("tancrmExportCsv", {
    fields: ["name", "email"],
    segmentId: segment.id,
  });
  assert.deepEqual(exported, {
    count: 1,
    csv: "name,email\r\n'=formula,new-portability@consumer.example.test\r\n",
  });
  assert.equal((await requestOp("tancrmExportCsv", { fields: ["ownerId"] })).status, 400);
  const rolledBack = await post("tancrmRollbackCsvSource", { sourceId: source.id, confirm: true });
  assert.equal(rolledBack.revokedLinks, 3);
  assert.equal(rolledBack.retainedCreatedContacts, 2);
  assert.equal(rolledBack.replayed, false);
  await restart();
  assert.equal(
    (await post("tancrmRollbackCsvSource", { sourceId: source.id, confirm: true })).replayed,
    true,
  );
  assert.ok((await requestOp("tancrmImportCsvBatch", input)).status >= 400);
  assert.equal((await post("tancrmGetContact", { id: existing.id })).email, existing.email);
  assert.equal(
    (await post("tancrmSearchContacts", { query: "new-portability@consumer.example.test" })).items
      .length,
    1,
  );
  const identities = await post("tancrmCreateCsvSource", {
    name: "Packed identity migration",
    evidence: "fixture:identity-attestation",
    attest: true,
  });
  const identityBatch = {
    sourceId: identities.id,
    keyHeader: "Row",
    subjectHeader: "Person",
    additionalSubjectHeaders: ["Other"],
    mapping: { name: "Name", email: "Email" },
    csv: [
      "Row,Person,Other,Name,Email",
      "1,A,,Alice,csv-identity-a@consumer.example.test",
      "2,B,,Bob,csv-identity-b@consumer.example.test",
      "3,B,A,Conflict,csv-identity-b@consumer.example.test",
    ].join("\n"),
  };
  const imported = await post("tancrmImportCsvBatch", identityBatch);
  assert.deepEqual(
    imported.items.map((row) => row.state),
    ["linked", "linked", "pending"],
  );
  await restart();
  const repeated = await post("tancrmImportCsvBatch", identityBatch);
  assert.ok(repeated.items.every((row) => row.replayed));
  const conflict = (await post("tancrmListCsvRows", { sourceId: identities.id }))[0];
  assert.ok(conflict);
  for (const email of [
    "csv-identity-a@consumer.example.test",
    "csv-identity-b@consumer.example.test",
  ]) {
    const contact = (await post("tancrmSearchContacts", { query: email })).items[0];
    assert.ok(contact);
    assert.ok(
      (
        await requestOp("tancrmResolveCsvRow", {
          sourceId: identities.id,
          rowId: conflict.id,
          contactId: contact.id,
          attest: true,
        })
      ).status >= 400,
    );
  }
  assert.equal(
    (await post("tancrmRollbackCsvSource", { sourceId: identities.id, confirm: true }))
      .revokedLinks,
    2,
  );
}
