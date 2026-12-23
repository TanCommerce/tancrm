import assert from "node:assert/strict";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { closeStore, getStorage } from "@tanstack/cms-core/server";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { createPostgresStorage } from "@tanstack/cms-store-postgres";
import { tancrmDefinition } from "tancrm/definition";
import { tancrm } from "tancrm";
import * as server from "tancrm/server";
import { verifyPackedNativeBundles } from "../../../scripts/consumer-native-bundles.mjs";
import { verifyPackedApi } from "../../../scripts/consumer-api.mjs";
import { verifyPackedIdentity } from "../../../scripts/consumer-identity.mjs";
import { verifyPackedPortability } from "../../../scripts/consumer-portability.mjs";
import { verifyPackedStore } from "../../../scripts/consumer-store.mjs";
import { verifyPackedWorkflows } from "../../../scripts/consumer-workflows.mjs";

// The caller owns the pool and the disposable database.
export async function verifyPostgresWorkflows(pool) {
  let grants = new Set(["read", "write"]);
  const setGrants = (values) => {
    grants = new Set(values);
  };
  function start() {
    defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
      blockTypes: [],
      storage: () => createPostgresStorage({ pool }),
      auth: { getUser: () => ({ id: "local-test", role: "admin" }) },
      plugins: [
        tancrm({
          authorize: ({ userId, action }) => userId === "local-test" && grants.has(action),
          resolveSiteId: () => "consumer-site",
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
              throw new Error("Unverified fixture");
            }
            return {
              subject: "verified-subject-a",
              proofType: "fixture-proof",
              verifierId: "fixture-verifier",
              verifiedAt: "2026-12-21T17:00:00.000Z",
            };
          },
          resolvePortalPrincipalId: ({ principalRef }) =>
            ({
              "fixture-principal": "fixture-principal-id",
              "client-1": "packed-client-1",
              "client-2": "packed-client-2",
            })[principalRef],
          resolveContactMailTransport: () => "packed-mail",
          allowEmailFreeContacts: true,
          enableDocumentPdf: true,
          resolveTaskAssigneeId: ({ assigneeRef }) =>
            assigneeRef === "staff-a" ? "host:staff-a" : undefined,
          resolveContactOwnerId: ({ ownerRef }) =>
            ownerRef === "staff-a" ? "host:staff-a" : undefined,
        }),
      ],
    });
  }
  const requestOp = (name, input, headers = {}) => {
    const origin = "https://consumer.example.test";
    return createCmsApiHandler()(
      new Request(origin + "/api/cms/v1/ops/" + name, {
        method: "POST",
        headers: { origin, "content-type": "application/json", ...headers },
        body: JSON.stringify(input),
      }),
    );
  };
  const post = async (name, input, headers) => {
    const response = await requestOp(name, input, headers);
    assert.equal(response.status, 200, name);
    return (await response.json()).result;
  };
  const restart = async () => {
    await closeStore();
    start();
  };
  try {
    start();
    const duplicate = { name: "Concurrent contact", email: "concurrent@consumer.example.test" };
    const creates = await Promise.all([
      requestOp("tancrmCreateContact", duplicate),
      requestOp("tancrmCreateContact", duplicate),
    ]);
    assert.deepEqual(
      creates.map((r) => r.status).sort((a, b) => a - b),
      [200, 409],
    );
    const contact = (await creates.find((r) => r.status === 200).json()).result;
    const updates = await Promise.all([
      requestOp("tancrmUpdateContact", { ...contact, name: "Concurrent update A" }),
      requestOp("tancrmUpdateContact", { ...contact, name: "Concurrent update B" }),
    ]);
    assert.deepEqual(
      updates.map((r) => r.status).sort((a, b) => a - b),
      [200, 409],
    );
    await verifyPackedWorkflows({ post, server });
    await verifyPackedApi({ post, server });
    await verifyPackedIdentity({ post, requestOp, server, restart, setGrants });
    await verifyPackedPortability({ post, requestOp, restart, setGrants });
    await verifyPackedNativeBundles({ post, requestOp, server, setGrants });
    await verifyPackedStore({ post, requestOp, server, restart, setGrants });
    const storage = await getStorage();
    const id = crypto.randomUUID();
    await assert.rejects(
      storage.transaction(async (tx) => {
        await tx.putDocument(
          {
            collection: "tancrm_rollback_probe",
            id,
            updatedAt: new Date().toISOString(),
            doc: { marker: "rollback" },
          },
          {
            published: false,
            locale: "en",
            slug: null,
            title: id,
            publishAt: null,
            unpublishAt: null,
            deletedAt: null,
          },
        );
        throw new Error("rollback probe");
      }),
      /rollback probe/,
    );
    assert.equal(await storage.getDocument("tancrm_rollback_probe", id), null);
  } finally {
    await closeStore();
  }
}
