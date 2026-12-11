# T-055 — Hands-on captures and Navigator (local UI/logic slice)

## What was built and why

R6 requires an AWS hands-on answer to use official sources with citations and to
mask secrets/account IDs before anything is sent. T-055 implements the phone/PC
UI and the pure request logic with synthetic data and a mocked cited answer.
It deliberately does **not** deploy AgentCore, call Bedrock, fetch AWS
documentation, or use real captures/user data.

### Files

- `services/shared/fixtures/make-fixtures.mjs` — generates
  `services/shared/fixtures/handson.json`.
- `services/shared/fixtures/handson.json` — one synthetic lab, three captures
  in the old `handson` key shape, tiny generated PNG data URLs, and the
  deterministic mock answer in the reader-unknown `handsonFixture` block.
  The existing read-only backup reader needed no change.
- `apps/web/src/lib/handson/navigator.ts` — pure masking, question building,
  safe official-source URL validation, `AskNavigator`, `MockNavigator`, the
  documented no-network `StrandsAgentCoreNavigator` stub, and `askNavigator`.
- `apps/web/src/handson/handson-fixture.ts` — binds the parsed lab/shots,
  generated images, and mock answer.
- `apps/web/src/handson/handson-store.ts` — immutable fixture base plus
  in-memory/injected-storage edits. Storage key:
  `reinvent-next:handson:v1:synthetic-user-001`.
- `apps/web/src/handson/HandsOnScreen.tsx` — lab list/detail, capture editor,
  inline Navigator panel, answer/sources/grounded note, memo append.
- `apps/web/src/components/screens.tsx` — routes `ハンズオン` to the screen.
- `services/shared/handson-navigator.test.mjs` — 16 unit tests.
- `apps/web/tests/handson.spec.ts` — 9 Playwright tests.
- `apps/web/README.md`, `services/agents/navigator/README.md`,
  `.kiro/specs/reinvent-next-foundation/tasks.md` — documentation.

### Behavior

- Captures show a generated-PNG thumbnail, editable OCR text, and an editable
  note. The lab has three captures; `shot-002` already has a saved Navigator
  answer and `shot-001`/`shot-003` do not.
- `次にやること` / `エラーの原因` opens an inline panel with:
  - masked-text counts for access keys, account ids, emails, etc.;
  - editable masked text (never the raw OCR in the outgoing request),
    optional question, `送信文 N / 500 文字`, and exact preview;
  - `送信` (calls `MockNavigator`), `キャンセル`, and a loading state;
  - the answer, official source links, and grounded/warning note.
- Saving writes only the capture's `navigator` field in the local store.
  `メモに追加` is a separate explicit action and appends once per answer.
  Errors show a Japanese message and keep all text. A persistent notice says
  the answer is a local mock until the backend is connected.
- `askNavigator` masks/caps the outgoing question again and keeps only
  `https://docs.aws.amazon.com/...` sources. An answer with no safe citation
  is marked ungrounded. The future Strands/AgentCore implementation is a
  documented stub that throws before any network access.

### What is mocked

- The answer and source list come from `handsonFixture.mockAnswer`; no
  retrieval, model, Bedrock, AgentCore, or network call occurs.
- The "official" source URLs are real documentation URLs but their contents
  are not fetched or verified at runtime.
- The capture images are 24×24 generated solid-color PNGs, not screenshots.
- The lab/captures are synthetic. No owner data, real account, real secret,
  real email, or real AWS resource is used.

## Verification

Target: **local only**. No AWS calls, no deployment, no real user data.

### Unit / type / build checks

| Command | Result |
|---|---|
| `npm run check` | **159 tests pass** (16 new hands-on tests) |
| `npm run typecheck` | pass |
| `apps/web npm run build` | pass |
| `cd apps/web && npx astryx doctor --built dist` | **15 pass / 0 fail** |

New unit coverage includes: fixture key shape and data URLs; access keys,
40-character secret-like strings, long tokens, ARN account ids, standalone
account ids, and emails; no false positives for times, room numbers, session
codes, or bare S3 ARNs; key lines; 380-character screen part; 500-character
question cap; emoji/surrogate safety; no raw secrets in the question; safe
`docs.aws.amazon.com` URL filtering; deterministic mock; outgoing re-mask;
ungrounded fallback; and the no-network AgentCore stub.

### Playwright

`apps/web/tests/handson.spec.ts` runs at **412x915** and **1280x800** plus a
keyboard test at 1280x800. Nine tests pass:

1. Lab list/detail, three generated thumbnails, editable OCR/note, saved
   answer, official source links with `noopener noreferrer`, mock notice,
   layout and no external requests.
2. Masked counts, masked editable text, optional question, <=500-character
   outgoing preview, no raw secrets, cited answer, save without note write,
   persistence after `page.reload()`, and memo append only on tap.
3. Cancel preserves panel text; `?navigator=error` shows the Japanese error
   and keeps text/question.
4. `?navigator=slow` shows loading and then the cited answer.
5. Keyboard opens the panel, types a question, and cancels.

Each test also asserts no external requests; layout checks assert no
horizontal overflow and 40px-minimum targets. The full suite passes:
**167 tests** (3.7 minutes), including the 9 new hands-on tests.

### What was not verified

- **Real AgentCore / Strands backend**: no deployment, `InvokeAgentRuntime`,
  IAM, inbound auth, cold start, p50/p95 latency, actual billing, or
  cross-user isolation. The `StrandsAgentCoreNavigator` stub is intentional.
- **Live AWS sources**: no retrieval, freshness, relevance, content hash, or
  update process. The mock sources are fixed fixture data.
- **Real captures**: no real screenshot, Rekognition OCR, secret, account, or
  user data. Masking is tested on synthetic and runtime-generated strings.
- **Real devices/browsers**: Playwright Chromium phone/desktop emulation
  only; no physical phone, Safari, or non-Chromium browser.
- **Production data path**: no IndexedDB/S3 restore integration, no real
  owner identity, and no deployed app test.

## Data safety / cost / remaining risks

- The fixture is synthetic. The only access-key-shaped value is AWS's
  documented example `AKIAIOSFODNN7EXAMPLE`; the account id is the
  documentation example `123456789012`; email uses `example.com`. No real
  account id appears in the repository.
- The reader is unchanged; `handsonFixture` images are unknown to it. The
  store never mutates the fixture or parsed backup, and saving a Navigator
  answer cannot write the note. `メモに追加` is explicit and idempotent per
  saved answer.
- Local storage is keyed to the synthetic user and stores only synthetic
  edits/answers. Storage failures fall back to memory.
- Cost is **¥0** for this slice: no AWS service, network call, or deployment.
  Future backend cost must re-check the T-041 arithmetic (about
  **$2.09/day (¥313)** at the conservative 125-answer/day cap) before launch.

Remaining backend work (from T-041/T-055):

1. Reviewed official-source corpus or an approved managed retrieval source.
2. Identity-scoped capture reads and owner-derived authorization.
3. AgentCore CodeZip scaffold, `cdk diff`, least-privilege execution role,
   inbound Cognito/IAM auth, disposable deploy, and the `navigator` flag.
4. Per-identity daily model/answer caps, per-IP limits, token/timeouts,
   concurrency, log scrubbing, budget alarms, and cross-user isolation tests.
5. Runtime cold-start/latency/cost measurement and deployed phone/PC tests.
6. Replace `MockNavigator` behind `AskNavigator` without changing the UI.

## Remaining questions

- Which owner-scoped endpoint will serve `AskNavigator`, and will it call the
  Python Strands Runtime directly or through the existing model-policy
  gateway boundary?
- Which retrieval source (reviewed bundle, Knowledge Bases, AWS Context, or
  approved MCP) will replace the fixture sources?
- Where should saved Navigator answers live in the real backup schema so the
  old app can ignore them and the new app can restore them?
