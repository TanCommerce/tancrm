import { createFileRoute } from "@tanstack/react-router";
import { handleCrmApiRequest } from "tancrm/server";
import { fixtureSiteId } from "../incoming-fixtures.server.ts";

// Disposable test credentials are scoped to the local browser runner.
function run({ request }: { request: Request }) {
  const secret = process.env.TANCRM_TEST_SESSION;
  return handleCrmApiRequest(request, {
    basePath: "/api/crm",
    siteId: fixtureSiteId,
    verifyKey: (r) => {
      const token = r.headers.get("authorization");
      if (!secret || !token?.startsWith("Bearer " + secret + ".")) {
        return undefined;
      }
      const keyId = token.slice(("Bearer " + secret + ".").length);
      if (!["writer", "reader", "revoked"].includes(keyId)) {
        return undefined;
      }
      return {
        keyId,
        siteId: fixtureSiteId,
        scopes: keyId === "reader" ? ["contacts:read"] : ["contacts:read", "contacts:write"],
      };
    },
    isKeyActive: (grant) => grant.keyId !== "revoked",
  });
}
export const Route = createFileRoute("/api/crm/$")({
  server: { handlers: { GET: run, POST: run, DELETE: run } },
});
