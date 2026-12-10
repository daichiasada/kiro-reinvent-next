---
inclusion: fileMatch
fileMatchPattern: "{infra,services}/**/*"
---

# AWS cost and security rules

## Before adding a resource

1. Can an existing resource do the job? Prefer reuse.
2. Does it have a worst-case daily cost above ¥10,000? If yes, do not add it.
3. Is the price verified on the AWS pricing page? If not, write `未確認` and do not ship a default.
4. Is it available in the target region? Record the region check.

## Cost formulas to include in a child issue

```text
requests/day = min(hard product cap, plausible user demand)
cost/day     = sum over resources of (requests/day × unit price)
worst case   = same formula with the maximum token/GB/second unit
```

Every model call must set a maximum token count. Every public endpoint must have a per-IP limit and
per-day limit. Every Lambda must have a timeout, memory limit, and concurrency limit where
available.

## Identity and data isolation

- User data is always scoped to the Cognito identity ID, not the user-pool `sub`.
- S3 prefixes are `.../<identityId>/...`; IAM policies use the same prefix.
- DynamoDB rows use the identity ID as the partition key or a leading key, enforced by
  `dynamodb:LeadingKeys`.
- The server derives the owner from the verified credential or a server-side mapping. Never trust
  a caller-supplied owner ID.

## Share links and AI access

- Public read-only links use unguessable UUIDs and are revocable.
- Optional passcodes are stored as PBKDF2 hashes and checked server-side with rate limits.
- Presigned content URLs have a short TTL and are never used for authorization.
- Share payloads never contain: credentials, access keys, `photoOriginal`, precise location
  trails, conversation text, or caption full text unless the owner explicitly enabled that category
  for that link.
- `noindex`, `no-store`, and `no-referrer` are the default headers for share and Markdown content.

## Deployment

- Review `cdk diff` before every deploy. No resource replacement or deletion without explicit
  approval.
- Validate new backends in a disposable test stack first when practical, then destroy it.
- Keep the existing production app working. Never point its config at an experimental stack.