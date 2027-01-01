# Local TanCRM staging pilot

This pilot builds the staff workspace from the published `tancrm@0.1.3` and `@tancrm/react@0.1.3` packages with the repository's pinned TanStack CMS build. It uses PostgreSQL 17, a dedicated database login, and individual staff credentials.

## Prepare and run

Install the Node.js and pnpm versions supported by the TanCRM repo, plus PostgreSQL 17 client and server tools. Ensure `initdb`, `pg_ctl`, `psql`, `pg_dump`, and `pg_restore` are on PATH. On macOS with Homebrew PostgreSQL 17, prepend the result of `brew --prefix postgresql@17` followed by `/bin` to PATH. Use a non-root account and ports 4183 and 55483 on loopback.

From the TanCRM checkout:

```sh
pilot_root=$(mktemp -d /tmp/tancrm-staging.XXXXXX)
sh pilots/staging/prepare.sh "$pilot_root/app"
sh pilots/staging/rehearse.sh "$pilot_root/app" --serve
```

The preparation script creates a standalone project in a new directory. Keep its `pnpm-lock.yaml` for subsequent frozen installs. The rehearsal creates a disposable PostgreSQL cluster and prints its artifact directory. With `--serve` the restored staff workspace stays available at <http://127.0.0.1:4183/staff/contacts> until you stop the command with Ctrl-C. Omit `--serve` for a verification run that stops both services on exit.

Sign into the browser prompt as `writer` or `reader`, using the corresponding password from the printed `staff-tokens.json` path. Use a private window or a separate browser profile to switch identities. The `other` staff account belongs to a separate site. The `invalid` entry exists only to verify rejection.

The app validates each random credential against a server-side digest and derives the actor, site, and CRM grants from its own configuration. Both the HTTP application and database bind to loopback. Basic authentication sends the credential on each request. Keep this pilot on loopback and use synthetic records. A remotely accessible host needs HTTPS and a host identity adapter appropriate for its deployment. Keep credentials, environment files, and backup archives private.

## Access and recovery checks

The rehearsal verifies these cases against the built app:

- A guest and an invalid credential receive HTTP 401.
- The authenticated reader loads the staff Contacts route and can read the writer's synthetic contact. A reader's create request receives HTTP 403.
- The second site cannot access the contact by ID or find it through search.
- `pg_dump` creates a custom archive after the source app stops. `pg_restore --exit-on-error` loads it into a separate empty database owned by the application login.
- The restored app returns the same contact, including its ID and revision, and still excludes it from the second site's search.

The artifact directory contains the PostgreSQL logs, app logs, synthetic backup, and expected record for inspection. Treat backups as private data. Use a fresh rehearsal if a port is occupied or a build is stale. If restoration fails, keep the original database intact, inspect the PostgreSQL log, and retry into a fresh empty recovery database. A successful rehearsal verifies this single local host and PostgreSQL setup.

## Recorded result

The local rehearsal passed with PostgreSQL 17.12. Both TanCRM package integrity values in the generated lockfile matched the [0.1.3 release evidence](../../parity/evidence/released-0.1.3.json). The production build served the authenticated staff route. The access checks and backup restore checks above passed against the running app. The restored database was then left serving the local pilot.

## Hosted rehearsal

The [Staging rehearsal workflow](../../.github/workflows/staging-rehearsal.yml)
runs when the pilot, starter, or CMS setup changes. It can also run on demand
from GitHub Actions. It builds the standalone pilot using the public package
versions, then runs the same staff access and restore assertions against a
disposable PostgreSQL 17 service. The hosted run stops after verification.
