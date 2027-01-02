import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const [phase, directory, origin] = process.argv.slice(2);
const users = JSON.parse(readFileSync(directory + "/staff-tokens.json", "utf8"));
function request(path, user, data) {
  const headers = { origin };
  if (user) {
    headers.authorization = "Basic " + Buffer.from(user + ":" + users[user]).toString("base64");
  }
  if (data) {
    headers["content-type"] = "application/json";
  }
  return fetch(origin + path, {
    method: data ? "POST" : "GET",
    headers,
    body: data ? JSON.stringify(data) : undefined,
    redirect: "manual",
  });
}
const op = (name, user, input) => request("/api/cms/v1/ops/tancrm" + name, user, input);
const payload = { name: "Staging backup fixture", email: "staging-backup@example.test" };
async function success(response) {
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).result;
}

if (phase === "create") {
  assert.equal((await request("/staff/contacts")).status, 401);
  assert.equal((await op("SearchContacts", "invalid", { query: payload.email })).status, 401);
  const page = await request("/staff/contacts", "reader");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /aria-label="Contact directory"/);
  const stylesheets = [...html.matchAll(/href="(\/assets\/[^"]+\.css)"/g)];
  assert.ok(stylesheets.length > 0, "React host must reference a built stylesheet");
  const css = await Promise.all(
    stylesheets.map(async ([, path]) => {
      const stylesheet = await request(path, "reader");
      return stylesheet.ok ? stylesheet.text() : "";
    }),
  );
  assert.match(css.join("\n"), /\.tancrm/);
  console.log("Installed React contact directory renders and serves its styles.");
  assert.equal((await op("CreateContact", "reader", payload)).status, 403);
  const contact = await success(await op("CreateContact", "writer", payload));
  assert.equal(contact.email, payload.email);
  const read = await success(await op("GetContact", "reader", { id: contact.id }));
  assert.deepEqual(read, contact);
  const other = await op("GetContact", "other", { id: contact.id });
  assert.ok([403, 404].includes(other.status));
  assert.ok(!(await other.text()).includes(payload.email));
  const search = await success(await op("SearchContacts", "other", { query: payload.email }));
  assert.deepEqual(search.items, []);
  writeFileSync(directory + "/expected-contact.json", JSON.stringify(contact));
  console.log(
    "Guest and invalid credentials denied, staff roles enforced, and second site isolated.",
  );
} else if (phase === "restore") {
  const expected = JSON.parse(readFileSync(directory + "/expected-contact.json", "utf8"));
  assert.deepEqual(await success(await op("GetContact", "reader", { id: expected.id })), expected);
  const search = await success(await op("SearchContacts", "other", { query: payload.email }));
  assert.deepEqual(search.items, []);
  console.log("Restored contact ID, fields, revision, and site isolation verified.");
} else {
  throw new Error("Expected create or restore.");
}
