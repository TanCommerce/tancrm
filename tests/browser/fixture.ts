import { expect } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";

export const origin = "http://127.0.0.1:4179";
export async function signIn(context: BrowserContext, user: string) {
  await context.addCookies([
    {
      url: origin,
      name: "test_session",
      value: process.env.TANCRM_TEST_SESSION + "." + user,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

export async function save(context: BrowserContext, name: string, email: string, status = "lead") {
  const response = await context.request.post(origin + "/api/cms/v1/ops/tancrmCreateContact", {
    data: { name, email, status },
    headers: { origin },
  });
  expect(response.status()).toBe(200);
}

export async function checkPrivacy(page: import("@playwright/test").Page, values: Array<string>) {
  const state = await page.evaluate(async () => ({
    path: location.href,
    history: history.state,
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
    databases: "databases" in indexedDB ? (await indexedDB.databases()).map((db) => db.name) : [],
    caches: await window.caches.keys(),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    urls: performance.getEntriesByType("resource").map((entry) => entry.name),
  }));
  expect(state.overflow).toBe(false);
  expect(state.databases).toEqual([]);
  expect(state.caches).toEqual([]);
  for (const value of values) {
    expect(JSON.stringify(state)).not.toContain(value);
    expect(JSON.stringify(state)).not.toContain(encodeURIComponent(value));
  }
}

export async function openEditor(page: import("@playwright/test").Page, email: string) {
  await page.goto("/staff/contacts");
  const field = page.getByRole("searchbox");
  await field.fill(email);
  await field.press("Enter");
  await page
    .getByRole("list", { name: "Contacts" })
    .getByRole("button")
    .filter({ hasText: email })
    .press("Enter");
  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
}
