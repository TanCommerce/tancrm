# Contributing to TanCRM

Use [GitHub Issues](https://github.com/TanCommerce/tancrm/issues) for bug
reports and feature requests. Use the [security policy](SECURITY.md) for
suspected vulnerabilities. Use synthetic contacts and companies when sharing
examples, logs, or screenshots.

## Set up the workspace

Install Git, tar, a supported Node.js version as listed in the [README](README.md),
and the repository's pinned pnpm version. From the repository root, run:

```sh
node scripts/prepare-cms.mjs
pnpm install --frozen-lockfile
pnpm run ready
```

The preparation script builds the pinned TanStack CMS revision. See the
[project handoff](RESUME.md) for architecture and parity records.

## Prepare a pull request

- Explain the problem, the change, and what you verified.
- Run focused checks and `pnpm run ready`. Run `pnpm run test:browser` for staff
  workspace changes. See the [staging runbook](pilots/staging/README.md) for
  the PostgreSQL access and restore rehearsal.
- Use Changesets for package changes that need release notes. Use an empty
  changeset for repository changes that do not require a package release.
- Update relevant setup instructions when behavior changes.
