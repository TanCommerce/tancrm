import { defineCms } from "@tanstack/cms-core";
import { commitDocument } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { tancrm } from "tancrm";
import { definition } from "./definition.ts";

// Test-only identities issued by the local runner. No session is accepted outside its run.
const secret = process.env.TANCRM_TEST_SESSION;
if (!secret) throw new Error("Start this disposable host through the browser test runner.");
const users = ["reader", "writer", "second", "submitter", "staff", "client"];
defineCms(definition, {
  blockTypes: [],
  storage: () => createPgliteStorage(),
  auth: {
    getUser: ({ request }) => {
      const cookies = request.headers.get("cookie")?.split(/;\s*/) ?? [];
      const id = users.find((user) => cookies.includes("test_session=" + secret + "." + user));
      return id && id !== "client" ? { id, role: "editor" } : null;
    },
  },
  plugins: [
    tancrm({
      authorize: ({ userId, action }) =>
        userId === "writer" ||
        userId === "second" ||
        (action === "read" ? userId === "reader" : userId === "submitter"),
    }),
  ],
});
await commitDocument("article", "welcome", { title: "A guide to the garden", published: true });
