# TanCRM creator 0.1.1 release verification

GitHub Actions published [`@tancrm/create@0.1.1`](https://www.npmjs.com/package/@tancrm/create/v/0.1.1) as `latest` on January 2, 2027. The trusted publisher used `TanCommerce/tancrm` and `.github/workflows/publish-creator.yml` from `main` at `c70d6eea9158254c836a0e81c997cb7909323cec`. [Release run](https://github.com/TanCommerce/tancrm/actions/runs/53277051674) · [Sigstore provenance](https://search.sigstore.dev/?logIndex=4700903098)

The post-publish smoke job downloaded the public archive and matched its SHA-256 to the archive packed by the publish job.

```text
28137dcfdd775e5f6d722718545c7814177c6c8956d2d48598a10824f4411741
```

The smoke ran `npm create @tancrm@0.1.1 staff-workspace` from a fresh directory with a fresh npm cache. It checked the generated package pins for TanCRM and React 0.1.3, prepared the pinned TanStack CMS build, installed dependencies, and started the loopback development server. It rendered Contacts, seeded synthetic data, and read back a synthetic contact through the CRM API. The smoke exercised the starter’s development staff identities. [Smoke job](https://github.com/TanCommerce/tancrm/actions/runs/53277051674/job/164992247783)

The [version PR](https://github.com/TanCommerce/tancrm/pull/117) bumped the creator and scaffold examples. The [CI lookup fix](https://github.com/TanCommerce/tancrm/pull/119) and [archive directory fix](https://github.com/TanCommerce/tancrm/pull/120) enabled the successful release run.
