# T-020 — Read-only re:Translate backup reader

## What was built and why

A pure TypeScript reader for the existing `retranslate` backup `data.json`
format, so later tasks can display the owner's existing records without
modifying them or calling the production app. The reader is read-only: it
parses a caller-supplied object and resolves blobs only through an injected
`BlobStore`.

Files:

- `services/shared/types.ts` — independent JSON-facing types for reports,
  entries, conversations, camera shots, hands-on labs/shots, timeline
  fixes/overrides, operation log/caption text, and trash. Reference files in
  the old app are named in a comment; nothing is imported from it.
- `services/shared/backup-reader.ts` — `parseBackup` / `readBackup`,
  `isValidBlobKey` / `blobKeyProblem`, `BlobStore`, `MemoryBlobStore`, and
  `resolveBlob`.
- `services/shared/backup-reader.test.mjs` — 10 tests using `node:test`.
- `services/shared/fixtures/make-fixtures.mjs`,
  `fixtures/v1-minimal.json`, `fixtures/current.json` — deterministic
  synthetic fixtures.
- `services/shared/README.md` — reader documentation and limitations.
- `.kiro/specs/reinvent-next-foundation/tasks.md` — T-020 marked done.

## Fixture shapes

- `v1-minimal.json`: old/v1-like `schema`, `version`, `createdAt`, `main`
  (reports, entries, and the other old main stores), `local`, and `blobs`.
  It has no `handson`, `trash`, `blobStamps`, `timeline`, or `oplog`, which
  exercises the defaults.
- `current.json`: current shape with `main.trash`, `handson`, `blobStamps`,
  `photo` and `photoOriginal` refs, EXIF `takenAt`/`takenPos`,
  `hidden`/`shareHidden` overrides, operation log/caption text, and additive
  unknown keys (`futureFeature`, `futureStore`, `futureRowField`,
  `futureLocalKey`).

Both use the synthetic identity
`us-west-2:00000000-0000-0000-0000-00000000000a`; no real user data, email
addresses, AWS account IDs, or AWS calls.

## Verification

- `npm run check`: 19 tests pass (9 existing model-policy tests + 10 new
  backup-reader tests). Covers old/current fixtures, the `handsOn` alias,
  top-level trash, photo/photoOriginal refs, EXIF metadata, hidden flags,
  malformed-row skip counts, unknown keys, path traversal rejection, text
  safety caps, input immutability, and the in-memory blob store.
- `npm run typecheck`: `tsc --noEmit` passes.
- `npm run fixtures`: regenerates the committed JSON fixtures.

## What was not verified

- No real backup was read (the owner's real backup and all real user data
  were intentionally not used).
- No S3 or AWS call was made; no deployment was performed.
- Exact identity ID formatting is caller-provided. The old code's
  `backup/<identityId>/` prefix is known, but real-world key/identity
  variants remain unverified.
- Restore behaviour (the old app only adds missing rows) is deliberately not
  implemented in this read-only task.

## Remaining risks / follow-ups

- T-021 (old share-link compatibility) and T-022 (identity mapping) remain
  open.
- A future real-backup validation should run against a sanitized copy, not
  the owner's only backup, and must keep the old app untouched.