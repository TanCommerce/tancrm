import { exportPublicCmsContent } from "../src/public-transfer.ts";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import {
  initializeProposalTemplate,
  listProposalTemplates,
  getProposalTemplate,
  saveProposalTemplate,
} from "../src/proposal-templates.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("initializes one example repeatedly without overwriting staff edits", async () => {
  const [first, replay] = await Promise.all([
    initializeProposalTemplate("site-a", "staff"),
    initializeProposalTemplate("site-a", "staff"),
  ]);
  expect(replay).toEqual(first);
  expect((await listProposalTemplates("site-a")).items).toHaveLength(1);
  const edited = await saveProposalTemplate("site-a", "staff", {
    id: first.id,
    revision: first.revision,
    template: { ...first.template, title: "Edited proposal" },
  });
  expect(await initializeProposalTemplate("site-a", "staff")).toEqual(edited);
  expect((await getProposalTemplate("site-a", first.id, 1)).template.title).toBe(
    first.template.title,
  );
  await expect(getProposalTemplate("site-b", first.id)).rejects.toThrow();
  expect((await listProposalTemplates("site-b")).items).toHaveLength(0);
});

it("replays creation safely and rejects conflicting or stale changes", async () => {
  const input = {
    key: crypto.randomUUID(),
    revision: 0,
    template: {
      title: "Reusable",
      content: "Scope of work",
      notes: "",
      currency: "USD",
      valueMinor: 50_000,
      state: "active" as const,
    },
  };
  const first = await saveProposalTemplate("site-a", "staff", input);
  expect(await saveProposalTemplate("site-a", "staff", input)).toEqual(first);
  await expect(
    saveProposalTemplate("site-a", "staff", {
      ...input,
      template: { ...input.template, title: "Conflict" },
    }),
  ).rejects.toThrow();
  const archived = await saveProposalTemplate("site-a", "staff", {
    id: first.id,
    revision: first.revision,
    template: { ...first.template, state: "archived" },
  });
  expect(archived.template.state).toBe("archived");
  await expect(
    saveProposalTemplate("site-a", "staff", {
      id: first.id,
      revision: 0,
      template: first.template,
    }),
  ).rejects.toThrow();
  expect((await getProposalTemplate("site-a", first.id, 1)).template.state).toBe("active");
});

it("requires current read and write grants and keeps template revisions private", async () => {
  const example = await initializeProposalTemplate("site-a", "staff");
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmGetProposalTemplate", { id: example.id })).status).toBe(200);
    expect((await fixture.call("tancrmInitializeProposalTemplate", {})).status).toBe(403);
    expect(
      (
        await fixture.call("tancrmSaveProposalTemplate", {
          id: example.id,
          revision: example.revision,
          template: example.template,
        })
      ).status,
    ).toBe(403);
    fixture.grants.delete("read");
    fixture.grants.add("write");
    expect((await fixture.call("tancrmListProposalTemplates", {})).status).toBe(403);
    expect((await fixture.call("tancrmInitializeProposalTemplate", {})).status).toBe(403);
    await expect(exportPublicCmsContent(["tancrm_proposal_template"])).rejects.toThrow();
  } finally {
    fixture.grants.add("read");
    fixture.grants.add("write");
  }
});
