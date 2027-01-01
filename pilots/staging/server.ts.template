import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";

const handle = createStartHandler(defaultStreamHandler);
export default createServerEntry({
  async fetch(request) {
    const { authenticate } = await import("./cms.server.ts");
    if (!authenticate(request)) {
      return new Response(null, {
        status: 401,
        headers: {
          "WWW-Authenticate": 'Basic realm="TanCRM staging"',
          "Cache-Control": "no-store",
        },
      });
    }
    const response = await handle(request);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
});
