#!/bin/sh
set -eu
umask 077
pilot=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
app=$(CDPATH= cd -- "$1" && pwd)
case "${2:-}" in ""|--serve) ;; *) echo "Expected --serve or no second argument." >&2; exit 1 ;; esac
work=$(mktemp -d "${TMPDIR:-/tmp}/tancrm-pilot.XXXXXXXX")
pg_ctl_bin=$(command -v pg_ctl)
database_port=55483
origin=http://127.0.0.1:4183
app_pid=
stop_app() {
  if [ -n "$app_pid" ]; then
    kill "$app_pid" 2>/dev/null || true
    wait "$app_pid" 2>/dev/null || true
    app_pid=
  fi
}
cleanup() {
  stop_app
  "$pg_ctl_bin" -D "$work/postgres" -m fast stop >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
printf 'Pilot artifacts: %s\n' "$work"
initdb -D "$work/postgres" --auth-local=trust --auth-host=scram-sha-256 -U postgres > "$work/init.log"
"$pg_ctl_bin" -D "$work/postgres" -l "$work/postgres.log" -o "-h 127.0.0.1 -p $database_port -k $work" -w start
node --input-type=module - "$work" <<'JS'
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const directory = process.argv[2];
const token = () => randomBytes(32).toString("hex");
const tokens = { writer: token(), reader: token(), other: token(), invalid: token() };
const staff = Object.entries(tokens).filter(([id]) => id !== "invalid").map(([id, secret]) => ({
  id, site: id === "other" ? "site-b" : "site-a", grant: id === "reader" ? "read" : "write",
  sha256: createHash("sha256").update(secret).digest("hex"),
}));
const password = token();
writeFileSync(directory + "/staff-tokens.json", JSON.stringify(tokens));
writeFileSync(directory + "/app.env", `export TANCRM_STAFF_JSON='${JSON.stringify(staff)}'\nexport PGPASSWORD='${password}'\n`);
writeFileSync(directory + "/create.sql", `CREATE ROLE tancrm LOGIN PASSWORD '${password}';\nCREATE DATABASE staging OWNER tancrm;\nCREATE DATABASE recovery OWNER tancrm;\nREVOKE CONNECT ON DATABASE staging FROM PUBLIC;\nREVOKE CONNECT ON DATABASE recovery FROM PUBLIC;\n`);
JS
. "$work/app.env"
psql -X -v ON_ERROR_STOP=1 -h "$work" -p "$database_port" -U postgres -d postgres -f "$work/create.sql"
start_app() {
  (
    cd "$app"
    export TANCRM_DATABASE_URL="postgresql://tancrm:$PGPASSWORD@127.0.0.1:$database_port/$1"
    export NITRO_HOST=127.0.0.1 NITRO_PORT=4183 NODE_ENV=production
    exec node .output/server/index.mjs
  ) >> "$work/app.log" 2>&1 &
  app_pid=$!
  attempt=0
  until [ "$(curl -s -o /dev/null -w '%{http_code}' "$origin/staff/contacts")" = 401 ]; do
    kill -0 "$app_pid"
    attempt=$((attempt + 1))
    if [ "$attempt" -ge 30 ]; then cat "$work/app.log" >&2; exit 1; fi
    sleep 1
  done
}
start_app staging
node "$pilot/verify.mjs" create "$work"
stop_app
pg_dump -h 127.0.0.1 -p "$database_port" -U tancrm --format=custom --file="$work/staging.dump" staging
pg_restore -h 127.0.0.1 -p "$database_port" -U tancrm --exit-on-error --no-owner --dbname=recovery "$work/staging.dump"
start_app recovery
node "$pilot/verify.mjs" restore "$work"
if [ "${2:-}" = --serve ]; then
  printf 'Restored pilot: %s/staff/contacts\nCredentials: %s/staff-tokens.json\n' "$origin" "$work"
  wait "$app_pid"
fi
