# ADR 0003: Read-only AI access with per-share tokens

- Status: accepted
- Date: 2026-12-10

## Context

The owner wants AI assistants to read his conference records. The safest scope is read-only, and
the owner must be able to revoke access without changing the underlying records.

## Decision

1. A share is a projection of the records the owner is allowed to see, excluding hidden and
   trashed items.
2. AI access uses a separate token per share (or per projection), not the owner's Cognito session.
3. Raw tokens are shown once. Only a hash is stored. Tokens are revocable and can expire.
4. MCP and Markdown use the same projection, so the two access paths cannot drift.
5. The server derives the owner identity from the stored token row. It never trusts a client-provided
   owner id.
6. No tool can add, change, or delete a record. Write tools need a separate specification.

## Consequences

- An AI client can only see what the owner already sees, minus internal data such as photo
  originals and sync metadata.
- Revoking human sharing can also revoke the related AI tokens.
- The projection must be rebuilt on cloud sync, and the sync status must be visible.
