# Changesets

Every merge request that changes a published package needs a changeset describing the change and
its semver impact:

```bash
pnpm changeset
```

`publish-packages` runs `changeset version` before publishing, so packages are versioned
independently and only packages that actually changed are released. Demo applications are ignored.
