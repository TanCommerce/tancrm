import assert from "node:assert/strict";

// Verify native equivalents through the installed package and authenticated host operations.
// These fixtures do not contact the WordPress services.
export async function verifyPackedNativeBundles({ post, requestOp, server, setGrants }) {
  const controls = () => post("tancrmGetFeatureControls", {});
  async function feature(key, enabled) {
    const current = await controls();
    return post("tancrmUpdateFeatureControls", { key, enabled, revision: current.revision });
  }
  const initial = await controls();
  const previous = (key) => initial.features.find((item) => item.key === key).enabled;
  try {
    await feature("jetpackforms", true);
    const form = await post("tancrmSaveLeadForm", {
      id: crypto.randomUUID(),
      revision: 0,
      title: "Bundle enquiry",
      introduction: "",
      nameLabel: "Name",
      emailLabel: "Email",
      messageLabel: "Message",
      enabled: true,
    });
    const origin = "https://consumer.example.test";
    const submission = {
      submissionKey: crypto.randomUUID(),
      name: "Bundle visitor",
      email: "bundle-form@consumer.example.test",
      message: "Enquiry",
      website: "",
    };
    const request = (body) =>
      new Request(origin + "/enquiry", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const host = {
      siteId: "consumer-site",
      formId: form.id,
      allowedOrigin: origin,
      allowSubmission: () => true,
    };
    assert.equal(
      (await server.handleEnquiryWorkflowRequest(request(submission), host)).status,
      202,
    );
    assert.equal(
      (await server.handleEnquiryWorkflowRequest(request(submission), host)).status,
      202,
    );
    assert.equal(
      (
        await server.handleEnquiryWorkflowRequest(
          request({
            ...submission,
            submissionKey: crypto.randomUUID(),
            website: "spam",
          }),
          host,
        )
      ).status,
      400,
    );
    const incoming = () => post("tancrmListIncoming", { offset: 0, limit: 100 });
    assert.equal((await incoming()).items.filter((item) => item.instanceId === form.id).length, 1);
    await feature("jetpackforms", false);
    assert.equal(
      (await server.handleEnquiryWorkflowRequest(request(submission), host)).status,
      404,
    );

    await feature("mailpoet", true);
    const subscriber = await post("tancrmCreateContact", {
      name: "Bundle subscriber",
      email: "bundle-subscriber@consumer.example.test",
    });
    const consent = {
      contactId: subscriber.id,
      email: subscriber.email,
      eventKey: "bundle-grant",
      purpose: "bundle-newsletter",
      channel: "email",
      decision: "granted",
      occurredAt: "2025-01-01T00:00:00.000Z",
      evidenceRef: "bundle-proof",
    };
    const grant = await post("tancrmRecordSubscriberConsent", consent);
    assert.equal((await post("tancrmRecordSubscriberConsent", consent)).id, grant.id);
    const segment = await post("tancrmSaveSegment", {
      name: "Bundle subscribers",
      revision: 0,
      mode: "all",
      conditions: [{ field: "email", operator: "equal", value: subscriber.email }],
    });
    const filter = { purpose: consent.purpose, segmentId: segment.id };
    assert.equal((await post("tancrmGetSubscribers", filter)).total, 1);
    const exported = await post("tancrmExportSubscribers", filter);
    assert.equal(exported.count, 1);
    assert.ok(exported.csv.includes(subscriber.email));
    await post("tancrmRecordSubscriberConsent", {
      ...consent,
      eventKey: "bundle-withdraw",
      decision: "withdrawn",
      occurredAt: "2025-02-01T00:00:00.000Z",
    });
    await post("tancrmRecordSubscriberConsent", consent);
    assert.equal((await post("tancrmExportSubscribers", filter)).count, 0);
    setGrants(["read"]);
    try {
      assert.equal((await requestOp("tancrmRecordSubscriberConsent", consent)).status, 403);
    } finally {
      setGrants(["read", "write"]);
    }
    await feature("mailpoet", false);
    assert.ok((await requestOp("tancrmGetSubscribers", filter)).status >= 400);

    await feature("givewp", true);
    const donor = await post("tancrmCreateContact", {
      name: "Bundle donor",
      email: "bundle-donor@consumer.example.test",
    });
    const donation = {
      contactId: donor.id,
      donationKey: "bundle-donation",
      eventKey: "bundle-completed",
      currency: "USD",
      amountMinor: 10_000,
      refundedMinor: 0,
      status: "completed",
      occurredAt: "2025-01-01T00:00:00.000Z",
    };
    const first = await post("tancrmRecordDonation", donation);
    assert.equal((await post("tancrmRecordDonation", donation)).id, first.id);
    assert.equal(
      (await requestOp("tancrmRecordDonation", { ...donation, amountMinor: 20_000 })).status,
      409,
    );
    const refund = {
      ...donation,
      eventKey: "bundle-refund",
      status: "partially-refunded",
      refundedMinor: 3000,
      occurredAt: "2025-02-01T00:00:00.000Z",
    };
    await post("tancrmRecordDonation", refund);
    await post("tancrmRecordDonation", refund);
    const history = await post("tancrmListDonationEvents", { donationId: first.id });
    assert.equal(history.length, 2);
    assert.equal(
      (await post("tancrmListDonations", { contactId: donor.id })).items[0].refundedMinor,
      3000,
    );
    await feature("givewp", false);
    assert.ok((await requestOp("tancrmListDonations", { contactId: donor.id })).status >= 400);
  } finally {
    setGrants(["read", "write"]);
    for (const key of ["jetpackforms", "mailpoet", "givewp"]) {
      await feature(key, previous(key));
    }
  }
}
