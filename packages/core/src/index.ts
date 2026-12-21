import { CmsError, definePlugin, defineOp, getCmsConfig, hasPermission } from "@tanstack/cms-core";
import type { CmsOpContext } from "@tanstack/cms-core";
import { z } from "zod";
import { contactCollection, tancrmDefinition } from "./definition.ts";
import { contactFields, getContact, saveContact, searchInput, searchContacts } from "./contacts.ts";

type Action = "read" | "write";
export interface TancrmOptions {
  /** Confirm each current site grant. Writes require both read and write. */
  authorize: (grant: { userId: string; action: Action }) => boolean | Promise<boolean>;
}

export function tancrm(options: TancrmOptions) {
  async function canWrite(session: CmsOpContext["session"], userId: string) {
    return (
      hasPermission(session, "content.write") &&
      (await options.authorize({ userId, action: "write" })) === true
    );
  }

  async function staff({ actor, request, session }: CmsOpContext, action: Action) {
    const userId = session.user?.id;
    const allowed =
      getCmsConfig().auth?.getUser &&
      request &&
      (actor === "human" || actor === "api") &&
      session.isAuthenticated &&
      userId &&
      session.role &&
      hasPermission(session, "content.read") &&
      !session.agent &&
      !session.scope?.apiKeyId &&
      (!session.scope?.collections || session.scope.collections.includes(contactCollection.name)) &&
      (await options?.authorize?.({ userId, action: "read" })) === true &&
      (action === "read" || (await canWrite(session, userId)));
    if (!allowed || !userId) throw new CmsError("CRM staff access required.", "FORBIDDEN");
    return userId;
  }
  const ops = [
    defineOp({
      name: "tancrmContactAccess",
      method: "POST",
      access: "content.read",
      description: "Check whether the current CRM reader can also save contacts.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const userId = await staff(ctx, "read");
        return { canWrite: await canWrite(ctx.session, userId) };
      },
    }),
    defineOp({
      name: "tancrmCreateContact",
      method: "POST",
      access: "content.write",
      description: "Create a private CRM contact.",
      input: z.strictObject({ ...contactFields, status: contactFields.status.default("lead") }),
      async run(input, ctx) {
        return saveContact(input, await staff(ctx, "write"));
      },
    }),
    defineOp({
      name: "tancrmGetContact",
      method: "POST",
      access: "content.read",
      description: "Read a private CRM contact.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        await staff(ctx, "read");
        return getContact(input.id);
      },
    }),
    defineOp({
      name: "tancrmSearchContacts",
      method: "POST",
      access: "content.read",
      description: "Find private contacts by name, email and lifecycle status.",
      input: searchInput,
      async run(input, ctx) {
        await staff(ctx, "read");
        return searchContacts(input);
      },
    }),
    defineOp({
      name: "tancrmUpdateContact",
      method: "POST",
      access: "content.write",
      description: "Replace editable contact details at the observed revision.",
      input: z.strictObject({ ...contactFields, id: z.uuid(), revision: z.int().positive() }),
      async run({ id, revision, ...details }, ctx) {
        return saveContact(details, await staff(ctx, "write"), { id, revision });
      },
    }),
  ];
  return definePlugin({ definition: tancrmDefinition, runtime: { ops } });
}
