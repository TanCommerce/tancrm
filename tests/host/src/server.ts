import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";

const handle = createStartHandler(defaultStreamHandler);
export default createServerEntry({
  async fetch(request) {
    await import("./fixture.server.ts");
    return handle(request);
  },
});
