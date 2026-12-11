# ADR 0002: Treat the existing backup and share formats as the data contract

- Status: accepted
- Date: 2026-12-10

## Context

The owner's records are the most valuable asset in the system. They live on the phone and in the
S3 backup, with optional read-only share snapshots and AI tokens.

## Decision

The new app reads the existing formats before it writes new ones. Data changes are additive and
versioned.

### Compatibility rules

1. `data.json` may gain optional top-level keys. Readers must ignore unknown keys.
2. A row may gain optional fields. Old rows must remain valid.
3. The new app must not write to the existing app's local IndexedDB stores.
4. The new app must not overwrite or delete existing backups.
5. Restore only adds missing rows; it never replaces a newer row.
6. Photos keep their original bytes. Derivatives are separate keys or fields.
7. Share snapshots remain immutable. New sharing uses a projection; old snapshots stay readable.

### Read-only first

The first integration is read-only: the new app can display records and produce reports from a
copy. Write-back to the existing app's stores requires a separate specification and user approval.

## Consequences

- Migration can be tested against real backups without touching production.
- The old app can continue to run during the transition.
- Some duplication of parsing logic is expected; the parser should live in a shared package once it
  is stable.
