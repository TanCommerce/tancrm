import { createFileRoute } from "@tanstack/react-router";
import { handleClientPortalRequest } from "tancrm/server";
import { fixtureSiteId } from "../incoming-fixtures.server.ts";

// The disposable test host binds its signed session to a fixed principal.
function run({ request }: { request: Request }) {
  return handleClientPortalRequest(request, {
    verifyIdentity: (original) => {
      const secret = process.env.TANCRM_TEST_SESSION;
      const cookie = original.headers
        .get("cookie")
        ?.split(/;\s*/)
        .find((c) => c.startsWith("portal_session="));
      const prefix = "portal_session=" + secret + ".";
      if (!secret || !cookie?.startsWith(prefix)) {
        return undefined;
      }
      const grantId = cookie.slice(prefix.length);
      return { siteId: fixtureSiteId, principalId: fixtureSiteId + ":portal:client-test", grantId };
    },
  });
}
export const Route = createFileRoute("/api/client-portal")({ server: { handlers: { POST: run } } });
