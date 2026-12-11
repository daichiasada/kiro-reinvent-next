# Tasks: re:Invent Companion Next

Tasks are ordered. Dependencies are noted so Kiro can run independent tasks in waves. Task IDs are
also referenced in commits.

## Wave 0 — Repository and safety

- [x] **T-001 Create the GitHub repository and push the spec package.**
  - Repository created by the owner and the spec package pushed.
  - Depends on: owner approval of the repository name (done).
- [x] **T-002 Record architecture decisions.**
  - Create `docs/adr/0001-separate-repository.md` and
    `docs/adr/0002-data-contract.md` from the spec.
  - Depends on: T-001.
- [x] **T-003 Create runbooks.**
  - Add `docs/runbooks/deploy.md`, `rollback.md`, and `restore.md`.
  - Include how to leave the old app untouched.
  - Depends on: T-001.

## Wave 1 — Foundation

- [x] **T-010 Create the AWS CDK application.**
  - `infra/bin/`, `infra/lib/`, and a `ReInventCompanion` stack.
  - Done (T-010): environment-agnostic empty `ReInventCompanion` stack with synth-safe outputs; `npx cdk synth` passes. Web/API URL outputs are deferred until data/hosting resources exist because account/region/data ownership is undecided.
  - Depends on: T-001.
- [x] **T-011 Create the web app shell.**
  - Vite + React + TypeScript + Astryx.
  - Desktop sidebar and phone bottom navigation, with the correct breakpoint.
  - Done (T-011): `apps/web` with Astryx 0.7.22, `useDesktop` gated by
    `(min-width: 900px) and (pointer: fine) and (hover: hover)`, desktop sidebar and
    header/content frame, phone bottom tabs plus その他 sheet, and placeholder
    Timeline/Memos master-detail. `npm run build`, `npm run check`, and
    `npx astryx doctor --built dist` pass (16 pass / 0 fail); Playwright smoke has
    7 passing tests across 412x915, 360x780, 915x412, 740x360, and 1280x800. No
    backend, AWS, user data, or deployment. Details in `apps/web/README.md` and
    `qa/reports/T-011-web-shell.md`.
  - Depends on: T-001.
- [x] **T-012 Add the model-policy module.**
  - Model registry, timeouts, token caps, daily counters, and cost estimates.
  - Unit tests for caps, fallback order, and no direct model access from views.
  - Done (T-012): `services/shared/model-policy.ts` with registry, per-task defaults, feature flags (Ergo opt-in), limits, daily caps, cost estimates, and allowlist enforcement; `npm run check` and `tsc --noEmit` pass. README notes it is not yet wired to any AWS call.
  - Depends on: T-001.

## Wave 2 — Compatibility and data

- [ ] **T-020 Implement the backup reader.**
  - Read `retranslate` backups (data.json plus blobs) without modifying them.
  - Fixtures: old backup, hands-on backup, trash, and an unknown future key.
  - Depends on: T-010, T-011.
- [ ] **T-021 Implement old share-link compatibility.**
  - Render v1 and v2 share snapshots in the new viewer.
  - Preserve snapshot validation and no-index/no-store/no-referrer behavior.
  - Depends on: T-011.
- [ ] **T-022 Implement identity mapping.**
  - Map the signed-in user-pool `sub` to the existing Cognito identity ID.
  - No one-click access to another user's prefix.
  - Depends on: T-010.

## Wave 3 — Read-only AI access

- [ ] **T-030 Implement the personal-token MCP server.**
  - Streamable HTTP, read-only tools, token hash lookup, rate limits, and no content logs.
  - Depends on: T-020, T-022.
- [ ] **T-031 Implement Markdown and `llms.txt` publishing.**
  - Generate from the same snapshot builder as the viewer.
  - Depends on: T-021.
- [ ] **T-032 Implement the owner share and token UI.**
  - Preview exact content, category toggles, passcode, expiry, revoke, and copy.
  - Depends on: T-030, T-031.

## Wave 4 — re:Invent 2026 agent architecture

- [ ] **T-040 Amplify migration spike.**
  - Confirm the new Amplify experience, auth integration, and hosting behavior.
  - Write an ADR before changing the shell.
  - Depends on: T-011, T-022.
- [ ] **T-041 Strands + AgentCore Navigator spike.**
  - Build a disposable agent that answers one hands-on question with official sources.
  - Measure cold start, latency, and cost per answer.
  - Depends on: T-012.
- [ ] **T-042 Bedrock Gateway evaluation.**
  - Check preview access, model support, per-user budget controls, and prices.
  - Do not make production depend on it until the evaluation is written and approved.
  - Depends on: T-012.
- [ ] **T-043 Model comparison.**
  - Compare Nova 2 Lite, Ergo, and Claude Haiku 4.5 on the real ask, caption-summary, and
    recommendation sets. Keep the default unless the evidence supports a change.
  - Depends on: T-012.

## Wave 5 — Product features

- [ ] **T-050 Timeline and photo grid.**
- [ ] **T-051 Captions and conversation views.**
- [ ] **T-052 Photo map and location history.**
- [ ] **T-053 Memo reports and exports.**
- [ ] **T-054 Session recommendations from keynote captions.**
- [ ] **T-055 Hands-on captures and Navigator.**
- [ ] **T-056 Reference mode for colleagues.**

Each task must include phone and PC tests, a data-safety note, and a cost note. Dependencies: the
matching compatibility task and T-032.

## Wave 6 — Parallel use and cutover

- [ ] **T-060 Run both apps in parallel.**
  - Use a separate browser profile for the new app.
  - Verify no data is lost or double-deleted.
- [ ] **T-061 Write the cutover checklist.**
  - The owner decides when the new app becomes primary.
  - The old app remains available until explicitly retired.
- [ ] **T-062 Final regression and restore drill.**
  - Restore a backup into a clean profile and verify every feature.

## Decisions needed from the owner

1. Repository name and visibility.
2. AWS account and region for the new stack.
3. Which features must be in the first usable release.
4. Whether the new app may write to the existing backup bucket or needs a separate bucket.
5. Whether Bedrock Gateway and AgentCore previews are acceptable for non-production experiments.