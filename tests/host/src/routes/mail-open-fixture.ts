import { createFileRoute } from "@tanstack/react-router";
import { processContactMail, recordVerifiedContactMailOpen } from "tancrm/server";
import { fixtureSiteId } from "../incoming-fixtures.server.ts";

const receipts = new Map<string, string>();
function allowed(request: Request) {
  const secret = process.env.TANCRM_TEST_SESSION;
  return Boolean(
    secret &&
    request.headers.get("origin") === "http://127.0.0.1:4179" &&
    request.headers
      .get("cookie")
      ?.split(/;\s*/)
      .includes("test_session=" + secret + ".writer"),
  );
}
async function run({ request }: { request: Request }) {
  if (!allowed(request)) {
    return new Response(null, { status: 403 });
  }
  await processContactMail({
    siteId: fixtureSiteId,
    transportId: "fixture-mail",
    authorizeSender: async () => true,
    provider: {
      lookup: async ({ effectKey }) =>
        receipts.has(effectKey)
          ? { state: "accepted", receipt: receipts.get(effectKey)! }
          : { state: "absent" },
      send: async ({ effectKey }) => {
        const receipt = "fixture:" + effectKey;
        receipts.set(effectKey, receipt);
        return { state: "accepted", receipt };
      },
    },
  });
  try {
    const result = await recordVerifiedContactMailOpen(
      request,
      { siteId: fixtureSiteId, transportId: "fixture-mail" },
      {
        authorize: () => true,
        verify: async (original) => {
          if (!allowed(original)) {
            throw new Error("Denied");
          }
          const data = (await original.json()) as { mailId: string; observedAt: string };
          return {
            eventKey: "fixture-open:" + data.mailId,
            receipt: "fixture:tancrm:contact-mail:" + data.mailId,
            observedAt: data.observedAt,
            evidenceRef: "fixture:evidence",
          };
        },
      },
    );
    return Response.json(result);
  } catch {
    return new Response(null, { status: 400 });
  }
}
export const Route = createFileRoute("/api/mail-open-fixture")({
  server: { handlers: { POST: run } },
});
