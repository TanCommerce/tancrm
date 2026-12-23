import { createFileRoute } from "@tanstack/react-router";
import { createStoreSyncAdapter } from "tancrm/server";
import { fixtureSiteId } from "../incoming-fixtures.server.ts";

function run({ request, params }: { request: Request; params: { connectionId: string } }) {
  const verify = async (original: Request) => {
    if (original.headers.get("authorization") !== "Bearer " + process.env.TANCRM_TEST_SESSION) {
      throw new Error("Invalid fixture credential.");
    }
    return original.json();
  };
  const adapter = createStoreSyncAdapter({
    siteId: fixtureSiteId,
    connectionId: params.connectionId,
    verifyEvent: verify,
    verifyPage: verify,
  });
  return (
    request.headers.get("x-store-mode") === "page"
      ? adapter.receivePage(request)
      : adapter.receiveEvent(request)
  )
    .then((result) => Response.json(result))
    .catch(() => Response.json({ error: "Store request denied." }, { status: 403 }));
}
export const Route = createFileRoute("/api/store-sync/$connectionId")({
  server: { handlers: { POST: run } },
});
