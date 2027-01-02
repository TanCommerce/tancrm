#!/bin/sh
set -eu
umask 077
pilot=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
app=$(CDPATH= cd -- "$1" && pwd)
case "${2:-}" in ""|--serve) ;; *) echo "Expected --serve or no second argument." >&2; exit 1 ;; esac
work=$(mktemp -d "${TMPDIR:-/tmp}/tancrm-pilot.XXXXXXXX")
postgres_service=${TANCRM_PILOT_POSTGRES_CONTAINER:-}
database_port=${TANCRM_PILOT_POSTGRES_PORT:-55483}
app_port=${TANCRM_PILOT_HTTP_PORT:-4183}
case "$database_port:$app_port" in *[!0-9:]*) echo "Invalid pilot ports." >&2; exit 1 ;; esac
if [ -n "$postgres_service" ]; then
  case "$postgres_service" in *[!0-9a-f]*) echo "Invalid PostgreSQL container ID." >&2; exit 1 ;; esac
  test "${GITHUB_ACTIONS:-}" = true
else
  pg_ctl_bin=$(command -v pg_ctl)
fi
origin=http://127.0.0.1:$app_port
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
  if [ -z "$postgres_service" ]; then
    "$pg_ctl_bin" -D "$work/postgres" -m fast stop >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
printf 'Pilot artifacts: %s\n' "$work"
if [ -z "$postgres_service" ]; then
  initdb -D "$work/postgres" --auth-local=trust --auth-host=scram-sha-256 -U postgres > "$work/init.log"
  "$pg_ctl_bin" -D "$work/postgres" -l "$work/postgres.log" -o "-h 127.0.0.1 -p $database_port -k $work" -w start
fi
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
if [ -n "$postgres_service" ]; then
  docker exec -i "$postgres_service" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$work/create.sql"
else
  psql -X -v ON_ERROR_STOP=1 -h "$work" -p "$database_port" -U postgres -d postgres -f "$work/create.sql"
fi

postgres_client() {
  if [ -n "$postgres_service" ]; then
    tool=$1
    shift
    docker exec -i -e PGPASSWORD "$postgres_service" "$tool" -h 127.0.0.1 -p 5432 -U tancrm "$@"
  else
    tool=$1
    shift
    "$tool" -h 127.0.0.1 -p "$database_port" -U tancrm "$@"
  fi
}
start_app() {
  (
    cd "$app"
    export TANCRM_DATABASE_URL="postgresql://tancrm:$PGPASSWORD@127.0.0.1:$database_port/$1"
    export NITRO_HOST=127.0.0.1 NITRO_PORT="$app_port" NODE_ENV=production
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
node "$pilot/verify.mjs" create "$work" "$origin"
stop_app
postgres_client pg_dump --format=custom staging > "$work/staging.dump"
postgres_client pg_restore --exit-on-error --no-owner --dbname=recovery < "$work/staging.dump"
start_app recovery
node "$pilot/verify.mjs" restore "$work" "$origin"
if [ "${2:-}" = --serve ]; then
  printf 'Restored pilot: %s/staff/contacts\nCredentials: %s/staff-tokens.json\n' "$origin" "$work"
  wait "$app_pid"
fi
