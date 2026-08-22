# GitLab Release Operations

All mutation jobs require protected branches/tags and protected masked variables. Local commands are dry-run by default.

## Required variables

- Package publication: `CI_API_V4_URL`, `CI_PROJECT_ID`, `CI_JOB_TOKEN`.
- Schema publication: `SCHEMA_BUCKET`, `SCHEMA_CDN_BASE_URL`, `SCHEMA_PUBLISH_COMMAND`.
- Review apps: `REVIEW_BASE_URL`, `REVIEW_DEPLOY_COMMAND`, optionally `REVIEW_STOP_COMMAND`.
- Promotion: `SCHEMA_PROMOTE_FROM`, `SCHEMA_PROMOTE_TO`, `SCHEMA_PROMOTE_COMMAND`.
- Rollback: `SCHEMA_ROLLBACK_RELEASE`, `SCHEMA_ROLLBACK_ENV`, `SCHEMA_ROLLBACK_COMMAND`.
- Optional signing/provenance commands must use protected key material supplied by the runner; keys never enter artifacts.

## Local dry runs

```bash
node scripts/publish-schemas.mjs --dry-run
SCHEMA_PROMOTE_FROM=v1 SCHEMA_PROMOTE_TO=staging node scripts/promote-schemas.mjs --dry-run
SCHEMA_ROLLBACK_RELEASE=v1 SCHEMA_ROLLBACK_ENV=production node scripts/rollback-schemas.mjs --dry-run
```

Promotion and rollback change only an environment pointer to an immutable, checksum-recorded release. Never overwrite an existing release directory. Production jobs are manual and must be protected in GitLab environment settings.

If publication fails before pointer promotion, leave the environment unchanged and delete only the incomplete release. If health checks fail after promotion, run the rollback job with the last known-good immutable release id.
