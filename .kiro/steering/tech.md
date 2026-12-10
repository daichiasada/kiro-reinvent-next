---
inclusion: always
---

# Technology stack and constraints

## Runtime and language

- **TypeScript everywhere.** Node.js 24 for AWS Lambda. Browser code uses modern ES modules.
- **Package managers:** `npm` with lockfiles committed. Do not mix `pnpm`/`yarn` into a package.
- **Formatting and checks:** `tsc --noEmit`, the existing `node scripts/*-check.mjs` style of unit
  checks, and Playwright for end-to-end tests. Run `npx astryx doctor --built dist` for web UI
  changes.

## Front end

- React with Vite. One codebase serves phone and desktop.
- Astryx Design System (`@astryxdesign/core`) is the component library. Read
  `web/AGENTS.md` before adding UI. No raw `<div>` when a component exists; use tokens for color,
  spacing, and typography.
- Mobile and desktop are one app. Desktop uses a sidebar + master/detail shell at widths of at
  least 900px **and** `(pointer: fine) and (hover: hover)`. Landscape phones must remain in the
  mobile layout.
- Local data is IndexedDB. Keep schema upgrades additive. Never rewrite user records in place
  without an explicit action.

## AWS services

| Concern | Choice | Notes |
|---|---|---|
| Auth | Amazon Cognito (existing user pool and identity pool) | Reuse existing identities; never create a second login for the same person. |
| Web hosting | Amazon S3 + CloudFront | Static PWA and separate read-only bundles. |
| API | Lambda Function URLs / Amazon API Gateway | Prefer Function URLs with AWS_IAM auth for signed calls. Public read-only links use CloudFront OAC or the existing share pattern. |
| Data | Amazon DynamoDB and S3 | Scope IAM per user prefix or `cognito-identity.amazonaws.com:sub`. |
| AI models | Amazon Bedrock | Default: Nova 2 Lite. Optional: Ergo (`us.amazon.ergo-1.0`) and Claude Haiku 4.5. |
| Speech | Amazon Transcribe, Amazon Polly | Streaming speech recognition and text-to-speech. |
| Vision | Amazon Rekognition | OCR on captured images. |
| Embeddings | Amazon Titan Embed Text v2 | Candidate selection. |
| Agents | Strands + Amazon Bedrock AgentCore | Only in the new architecture, behind a feature flag. |
| Knowledge | Bedrock Knowledge Bases and AWS-approved MCP sources | Answers must cite sources. |

## Model access rules

- All model access goes through one model-policy module. No view calls a model directly.
- Default model: `us.amazon.nova-2-lite-v1:0` unless the current config says otherwise.
- Ergo mode is opt-in only, has a separate daily cap, and shows a slower-state indicator.
- Bedrock Gateway is a gated-preview candidate. Do not make production depend on it until it is
  generally available and its cost is understood.
- Amazon Web Search on Bedrock is an investigation item. It is only usable if the chosen model is
  supported. Never silently send private notes to a web search.

## Cost limits

The owner's rule is: **do not run a service whose worst-case cost could exceed about ¥10,000 per
day.** Each feature must document:

1. Unit price source and date.
2. Maximum requests per day and tokens per request.
3. Worst-case daily cost arithmetic.
4. The guard that enforces the limit (daily counter, per-IP limit, concurrency, token cap).

Treat prices as changing inputs, not constants. Re-check pricing before changing a model or cap.

## Safety rules

- No secrets in the repository. Never commit an AWS account ID.
- IAM policies must be least-privilege and scoped to the signed-in user's data.
- Any token or passcode is stored as a hash, shown once, and revocable.
- Public read-only endpoints must not allow one user to read another user's data.
- No automatic deletion of user content. Trash and recovery windows are explicit.
- Never use a public unauthenticated endpoint for private data.