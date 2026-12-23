import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { verifyPostgresWorkflows } from "../host/scripts/postgres-workflows.mjs";

const connectionString = process.env.TANCRM_TEST_POSTGRES_URL;
if (!connectionString) {
  throw new Error(
    "Set TANCRM_TEST_POSTGRES_URL to a test Postgres server with CREATE DATABASE permission.",
  );
}
const url = new URL(connectionString);
assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
const database = "tancrm_verify_" + randomBytes(12).toString("hex");
const admin = new pg.Pool({ connectionString, max: 1 });
let created = false;
let pool;
try {
  await admin.query('CREATE DATABASE "' + database + '"');
  created = true;
  url.pathname = "/" + database;
  pool = new pg.Pool({ connectionString: url.toString(), max: 10 });
  const connected = await pool.query("SELECT current_database() AS name");
  assert.equal(connected.rows[0].name, database);
  const version = await pool.query("SHOW server_version");
  await verifyPostgresWorkflows(pool);
  console.log("Postgres " + version.rows[0].server_version + " workflow verification passed.");
} finally {
  try {
    if (pool) {
      await pool.end();
    }
  } finally {
    try {
      if (created) {
        await admin.query('DROP DATABASE "' + database + '"');
      }
    } finally {
      await admin.end();
    }
  }
}
