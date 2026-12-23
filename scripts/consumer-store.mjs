import assert from "node:assert/strict";

// The host verifies synthetic requests. No store service or checkout is contacted.
export async function verifyPackedStore({ post, requestOp, server, restart, setGrants }) {
  const controls = await post("tancrmGetFeatureControls", {});
  assert.equal(controls.features.find((f) => f.key === "woo-sync").enabled, false);
  assert.ok(
    (
      await requestOp("tancrmCreateStoreConnection", {
        name: "Disabled",
        evidence: "fixture:disabled",
      })
    ).status >= 400,
  );
  const enabled = await post("tancrmUpdateFeatureControls", {
    key: "woo-sync",
    enabled: true,
    revision: controls.revision,
  });
  const a = await post("tancrmCreateContact", {
    name: "Store buyer A",
    email: "store-a@consumer.example.test",
    city: "Existing",
  });
  const b = await post("tancrmCreateContact", {
    name: "Store buyer B",
    email: "store-b@consumer.example.test",
  });
  const c = await post("tancrmCreateContact", {
    name: "Store buyer C",
    email: "store-c@consumer.example.test",
  });
  const product = await post("tancrmSaveContactTag", {
    label: "Packed store product",
    revision: 0,
  });
  const coupon = await post("tancrmSaveContactTag", { label: "Packed store coupon", revision: 0 });
  const connection = await post("tancrmCreateStoreConnection", {
    name: "Packed store",
    evidence: "fixture:store",
  });
  for (const [subject, contactId] of [
    ["account-a", a.id],
    ["account-b", b.id],
    ["account-c", c.id],
  ]) {
    await post("tancrmBindStoreIdentity", {
      id: connection.id,
      subject,
      contactId,
      evidence: "fixture:" + subject,
      attest: true,
    });
  }
  const mapping = await post("tancrmGetStoreMapping", { id: connection.id });
  await post("tancrmSaveStoreMapping", {
    id: connection.id,
    mapping: {
      ...mapping,
      productEnabled: true,
      couponEnabled: false,
      createInvoice: true,
      copyBilling: true,
      copyShipping: false,
      productTags: { sku: product.id },
      couponTags: { promo: coupon.id },
    },
  });
  const verify = async (request) => {
    if (request.headers.get("x-fixture-store") !== "accepted") {
      throw new Error("Unverified store");
    }
    return request.json();
  };
  const adapter = server.createStoreSyncAdapter({
    siteId: "consumer-site",
    connectionId: connection.id,
    verifyEvent: verify,
    verifyPage: verify,
  });
  const request = (body, signed = true) =>
    new Request("https://consumer.example.test/store", {
      method: "POST",
      headers: signed ? { "x-fixture-store": "accepted" } : {},
      body: JSON.stringify(body),
    });
  const event = {
    eventId: "paid-a",
    orderId: "order-a",
    subject: "account-a",
    version: 1,
    lifecycle: "active",
    status: "completed",
    currency: "USD",
    totalMinor: 6000,
    refundedMinor: 0,
    products: ["sku"],
    coupons: ["promo"],
    billingAddress: { city: "New", address1: "Street" },
    shippingAddress: { city: "Shipping" },
    settlements: [
      {
        externalId: "capture-a",
        amountMinor: 6000,
        feeMinor: 100,
        taxMinor: 0,
        discountMinor: 0,
        occurredAt: "2026-01-01T00:00:00.000Z",
        refunds: [],
      },
    ],
    invoicePricing: {
      currency: "USD",
      lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: 6000, taxBps: 0 }],
    },
  };
  await assert.rejects(adapter.receiveEvent(request(event, false)));
  const conflict = {
    ...event,
    eventId: "conflict",
    settlements: undefined,
    orderId: "order-conflict",
    subject: "unknown",
    email: a.email,
  };
  assert.equal((await adapter.receiveEvent(request(conflict))).state, "pending");
  const progress = await adapter.getProgress();
  const eur = {
    ...event,
    eventId: "paid-c",
    orderId: "order-c",
    subject: "account-c",
    currency: "EUR",
    totalMinor: 2000,
    products: [],
    coupons: [],
    invoicePricing: {
      currency: "EUR",
      lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: 2000, taxBps: 0 }],
    },
    settlements: [
      {
        externalId: "capture-c",
        amountMinor: 2000,
        feeMinor: 0,
        taxMinor: 0,
        discountMinor: 0,
        occurredAt: "2026-01-01T00:00:00.000Z",
        refunds: [],
      },
    ],
  };
  const page = { scanId: progress.scanId, cursor: null, nextCursor: "next", events: [event, eur] };
  // A conflicting second event interrupts the page after the first committed effect.
  await assert.rejects(
    adapter.receivePage(request({ ...page, events: [event, { ...event, status: "cancelled" }] })),
  );
  assert.equal(await adapter.getCheckpoint(), null);
  await restart();
  assert.equal((await adapter.receivePage(request(page))).cursor, "next");
  assert.equal((await adapter.receivePage(request(page))).replayed, true);
  await restart();
  assert.equal(await adapter.getCheckpoint(), "next");
  assert.equal((await adapter.receiveEvent(request(event))).replayed, true);
  const nextPage = { scanId: progress.scanId, cursor: "next", nextCursor: null, events: [] };
  assert.equal((await adapter.receivePage(request(nextPage))).cursor, null);
  assert.equal((await adapter.getProgress()).complete, true);
  await assert.rejects(adapter.receiveEvent(request({ ...event, totalMinor: 5999 })));
  const tags = await post("tancrmGetContactTags", { id: a.id });
  assert.deepEqual(
    tags.tags.map((tag) => tag.id),
    [product.id],
  );
  const contact = await post("tancrmGetContact", { id: a.id });
  assert.equal(contact.city, "Existing");
  assert.equal(contact.address1, "Street");
  assert.equal(contact.secondaryCity, "");
  const orders = await post("tancrmListStoreOrders", { id: connection.id });
  assert.equal(orders.length, 2);
  const orderA = orders.find((o) => o.orderId === "order-a");
  const orderC = orders.find((o) => o.orderId === "order-c");
  assert.equal(orderA.contactId, a.id);
  assert.equal(orderC.contactId, c.id);
  assert.ok(orderA.invoiceId);
  assert.ok(orderC.invoiceId);
  const euroLedger = await post("tancrmGetInvoiceLedger", { id: orderC.invoiceId });
  assert.equal(euroLedger.balance.currency, "EUR");
  assert.equal(euroLedger.balance.appliedMinor, 2000);
  assert.equal((await post("tancrmGetInvoice", { id: orderA.invoiceId })).state, "issued");
  assert.equal((await post("tancrmListInvoices", { contactId: a.id })).items.length, 1);
  assert.equal(
    (await post("tancrmGetInvoiceLedger", { id: orderA.invoiceId })).balance.appliedMinor,
    6000,
  );
  const segment = await post("tancrmPreviewSegment", {
    definition: {
      mode: "all",
      conditions: [
        { field: "storeOrderCount", operator: "equal", connectionId: connection.id, value: "1" },
      ],
    },
  });
  assert.deepEqual(
    segment.items.map((item) => item.id).toSorted((x, y) => x.localeCompare(y)),
    [a.id, c.id].toSorted((x, y) => x.localeCompare(y)),
  );
  const zero = await post("tancrmPreviewSegment", {
    definition: {
      mode: "all",
      conditions: [
        { field: "storeOrderCount", operator: "equal", connectionId: connection.id, value: "0" },
      ],
    },
  });
  assert.deepEqual(
    zero.items.map((item) => item.id),
    [b.id],
  );
  for (const [eventId, version, lifecycle, refundedMinor] of [
    ["refund", 2, "active", 1000],
    ["trash", 3, "trash", 1000],
    ["recover", 4, "recover", 1000],
    ["delete", 5, "delete", 1000],
  ]) {
    assert.equal(
      (
        await adapter.receiveEvent(
          request({
            ...event,
            eventId,
            version,
            lifecycle,
            refundedMinor,
            settlements: [
              {
                ...event.settlements[0],
                refunds: [
                  {
                    externalId: "refund-a",
                    amountMinor: 1000,
                    feeReturnedMinor: 25,
                    taxReversedMinor: 0,
                    discountReversedMinor: 0,
                    occurredAt: "2026-01-02T00:00:00.000Z",
                  },
                ],
              },
            ],
          }),
        )
      ).state,
      "applied",
    );
    const invoice = await post("tancrmGetInvoice", { id: orderA.invoiceId });
    assert.equal(
      invoice.state,
      lifecycle === "trash" || lifecycle === "delete" ? "deleted" : "issued",
    );
    const ledger = await post("tancrmGetInvoiceLedger", { id: orderA.invoiceId });
    assert.equal(ledger.balance.appliedMinor, 5000);
    assert.equal(ledger.balance.feeMinor, 75);
    assert.equal(ledger.balance.netMinor, 4925);
    assert.equal(ledger.receipts.length, 1);
    assert.equal(ledger.reversals.length, 1);
  }
  assert.equal(
    (await adapter.receiveEvent(request({ ...event, eventId: "late", version: 99 }))).state,
    "stale",
  );
  const history = await post("tancrmListStoreHistory", { id: connection.id, orderId: "order-a" });
  assert.deepEqual(
    history.map((h) => h.refundDeltaMinor),
    [0, 1000, 0, 0, 0],
  );
  const pending = await post("tancrmListStorePending", { id: connection.id });
  assert.equal(pending.find((item) => item.eventId === "conflict").reason, "email-only");
  const review = {
    id: connection.id,
    eventId: "conflict",
    contactId: a.id,
    evidence: "fixture:review",
    attest: true,
  };
  setGrants(["read"]);
  try {
    assert.equal((await requestOp("tancrmReviewStoreEvent", review)).status, 403);
  } finally {
    setGrants(["read", "write"]);
  }
  assert.equal((await post("tancrmReviewStoreEvent", review)).state, "applied");
  assert.equal((await adapter.receiveEvent(request(conflict))).replayed, true);
  assert.equal(
    (await post("tancrmListStoreOrders", { id: connection.id })).find(
      (o) => o.orderId === "order-conflict",
    ).contactId,
    a.id,
  );
  setGrants(["read"]);
  try {
    assert.equal(
      (await requestOp("tancrmDisconnectStore", { id: connection.id, confirm: true })).status,
      403,
    );
  } finally {
    setGrants(["read", "write"]);
  }
  await post("tancrmDisconnectStore", { id: connection.id, confirm: true });
  await assert.rejects(adapter.receiveEvent(request(event)));
  assert.equal(
    (await post("tancrmListStoreOrders", { id: connection.id })).find(
      (o) => o.orderId === "order-a",
    ).lifecycle,
    "delete",
  );
  await post("tancrmUpdateFeatureControls", {
    key: "woo-sync",
    enabled: false,
    revision: enabled.revision,
  });
}
