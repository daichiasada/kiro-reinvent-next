# Model comparison and selection decision

- Date: 2026-12-11
- Task: T-043
- Scope: Nova 2 Lite, Amazon Ergo, and Claude Haiku 4.5 for rewrite/recommendation/answer workloads
- Related: announcement A1/A11 in `docs/reinvent-2026-announcement-map.md`,
  `daichiasada/kiro-reinvent#42`, and `docs/adr/0005-bedrock-gateway.md`

## Sources

The measurements were made in the production repository, not by new calls from this repository:

- [daichiasada/kiro-reinvent Issue #42](https://github.com/daichiasada/kiro-reinvent/issues/42)
  and commit
  [249c621](https://github.com/daichiasada/kiro-reinvent/commit/249c6216795f36cba1d4030c2cd5fb9953d57be4),
  which added `translator/infra/scripts/ask-bench/results-issue42-technical-shared.json`,
  `venue-eval-issue42-pair.json`, and the model comparison section of
  [translator/qa/QA_REPORT.md](https://github.com/daichiasada/kiro-reinvent/blob/249c621/translator/qa/QA_REPORT.md).
- [session-picker/PICKER_DESIGN.md](https://github.com/daichiasada/kiro-reinvent/blob/249c621/session-picker/PICKER_DESIGN.md),
  section **“Ergo の実測 (2026-12-03)”**, with `qa/bench-models-results.json` and persona results.
- `services/shared/model-policy.ts` in this repository.

All measurements used us-west-2. Prices below are the measurement-time inputs used by those
benchmarks, not a fresh pricing-page verification. No production deployment or new AWS resource
was made for T-043.

## Current defaults

| Task | Model | Policy |
|---|---|---|
| Rewrite / search-query rewrite | Nova 2 Lite (`us.amazon.nova-2-lite-v1:0`) | Default |
| Caption/session summary | Nova 2 Lite | Default |
| Session recommendation | Nova 2 Lite | Default |
| Ask answer (quality) | Claude Haiku 4.5 (`us.anthropic.claude-haiku-4-5-20251001-v1:0`) | Default |
| Ergo mode | Amazon Ergo (`us.amazon.ergo-1.0`) | **Opt-in only**, separate 150 requests/day cap, 40 s timeout, slower-state indicator |

The old production ask path already used Nova 2 Lite for rewrite and Haiku 4.5 for the answer.
The old session picker used Nova 2 Lite by default. Ergo was added as an opt-in profile, not as a
production default.

### Caption/session summary coverage

The T-043 source set does not contain a dedicated caption-summary benchmark, and no new benchmark
was run for this document. The summary task stays on Nova 2 Lite: it is the cheap default for
short rewrite-like work, and there is no evidence in these measurements that justifies changing
it. A future summary-model change requires its own real caption-summary set and latency/cost/quality
comparison.

## Ask evaluation (Issue #42, 2026-12-10)

### Method

- **Technical 5 questions:** one Nova rewrite and one retrieval (AWS Knowledge MCP + Bedrock
  knowledge base) were shared by both answer models. The same rewritten query and passages went to
  Haiku and Ergo. Rewrite and retrieval costs are included in each answer's cost.
- **Venue 32 questions:** the same paired design; the existing evaluator checked answer type,
  required/forbidden text, allowed source URLs and HTTP status, and date notes. Calls were
  sequential, with no parallel retries.
- Ergo omitted `temperature`, used `maxTokens: 16000` (4000 for short chat), added a “think briefly”
  instruction, and counted cache read/write tokens as input. Other models kept
  `maxTokens: 900, temperature: 0.1`.

### Technical 5 questions

| Model | Grounded | `end_turn` | First-token median | Total median | Input median | Output median | Removed sentences | Total cost |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Haiku 4.5 | 4/5 | 5/5 | 2,798 ms | 4,067 ms | 4,398 | 215 | 1 | US$0.02707 |
| Ergo | 4/5 | 5/5 | 4,863 ms | 5,322 ms | 3,537 | 835 | 0 | US$0.03450 |

Ergo's first-token median was about **1.7x**, output tokens about **3.9x**, and total answer cost
about **1.27x** Haiku. Both models streamed successfully; Ergo did not need a non-streaming design.

Per-question total latency (ms), for reference:

| Question | Haiku | Ergo |
|---|---:|---:|
| lambda-timeout | 3,953 | 6,241 |
| s3-consistency | 4,067 | 3,883 |
| followup-price | 4,341 | 8,783 |
| off-topic | 1,852 | 2,429 |
| jp-events | 4,292 | 5,322 |

### Venue 32 questions (final saved paired run)

| Model | Passed | Grounded | First-token median | Total median | Input median | Output median | Removed sentences | Total cost |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Haiku 4.5 | **31/32** | 24/32 | **1,500 ms** | **3,174 ms** | 3,823 | 234 | 12 | **US$0.13031** |
| Ergo | 29/32 | 24/32 | 3,085 ms | 4,503 ms | 3,168 | 777 | 6 | US$0.15332 |

- Haiku failed `expo-friday` (answered “分かりません” despite material). Ergo failed
  `meet-expo-no-booth-word`, `expo-friday`, and `badge-sun`.
- An earlier exploratory Ergo run passed 32/32; the saved run passed 29/32. Output is
  nondeterministic, so a single run is not a stable quality estimate.
- Qualitative review (model-assisted, not human entailment review): Haiku was concise and handled
  tense/current context better in `jp-events`; Ergo was more explicit about uncertainty in
  `meet-booth-number` but used extra emphasis/long explanation and followed the requested format
  less well in `lambda-timeout`. Safety was equivalent in the booth-location case.

**Ask conclusion:** Haiku had better latency and cost and the better saved-run pass count. Quality
was mixed across individual answers, with no consistent Ergo improvement. Keep Haiku for quality
answers; do not make Ergo the default.

The saved benchmark total was **US$0.34520** (technical 0.06157 + venue 0.28363). Including direct,
exploratory, and interrupted calls, the report estimates less than **US$1** total. Measurement-time
unit prices were Nova 0.33/2.75, Haiku 1.10/5.50, and Ergo 1.10/3.30 USD per million input/output
tokens. Ergo at its 16,000-output-token cap would cost about US$0.0528 for output plus input.

## Session-picker evaluation (PICKER_DESIGN.md, 2026-12-03)

Five recommendation inputs were run twice per model with the same candidates and prompt. All were
real us-west-2 calls. Ergo needed special handling: it rejects `temperature`, reasons before tool
use, counts reasoning tokens as output, and exhausted a 1,500-token cap every time. A 16,000 cap
plus a “think briefly” instruction made tool calls succeed, but output varied from roughly 8,000 to
15,000 tokens.

| Model | Valid output | Within 25 s | Selected / requested | Filled by rules | Avg latency | p95 latency | Avg output | Cost/call |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Nova 2 Lite | 10/10 | 10/10 | 85/124 | 49/115 (43%) | **2.0 s** | **2.6 s** | 240 | **US$0.0024** |
| Ergo | 10/10 | 7/10 | **120/124** | **0/120 (0%)** | 21.8 s | 37.0 s | 8,573 | US$0.0337 |
| Haiku 4.5 | 10/10 | 10/10 | **124/124** | 27/113 (24%) | 4.7 s | 6.4 s | 772 | US$0.0111 |

Ergo made the best picks: it filled the requested count, had no overlap/travel failures, and needed
no rule-based completion. However, at the production 25 s timeout only **2/6 personas** received an
AI plan (the other 4 fell back to the simple mode), and only **1/3** post-chat recommendations
stayed within the timeout. Nova returned AI plans for 12/12 personas. Ergo chat itself worked
(8/8 turns), but quality was similar to Nova at about 5x the chat cost.

### Worst-day cost at the picker's 1,500 calls/day cap

The source treats an interrupted call as still billable (unconfirmed) and uses ¥160/USD for the
estimate.

| Model | Average observed tokens | Maximum observed output | Output at cap (worst) | Within ¥10,000/day? |
|---|---:|---:|---:|---|
| Nova 2 Lite | US$3.6 (about ¥580) | US$4.0 | US$8.8 (about ¥1,400) | Yes |
| Ergo | US$50.6 (about ¥8,100) | US$82.4 (about ¥13,200) | US$87.4 (about ¥14,000) | **No** |
| Haiku 4.5 | US$16.6 (about ¥2,700) | US$19.7 | US$22.6 (about ¥3,600) | Yes |

**Picker conclusion:** Ergo produced better selections but averaged about **22 seconds** and cost
about **14x Nova per recommendation**. At the old shared 1,500-call cap, its worst-case day exceeded
the owner's ¥10,000 limit. It is suitable only as an opt-in mode with a separate cap, not as the
default. With this repository's 150 Ergo requests/day cap, the measured picker average would be
about US$5.06/day (about ¥810); the token cap and daily counter must still be enforced.

## Decision matrix

| Criterion | Nova 2 Lite | Haiku 4.5 | Ergo |
|---|---|---|---|
| Ask/rewrite/recommend role | Default for rewrite, summary, recommendation | Default for quality answers | Opt-in Ergo mode only |
| Ask quality | Shared rewrite/retrieval; not the answer model in the 5/32-question comparison | Best saved-run pass count (31/32), concise | Mixed (29/32 saved run); no consistent quality win |
| Ask latency | Rewrite path measured separately | Best first-token and total medians | About 2x first-token and slower total |
| Ask cost | Cheap rewrite/retrieval | Lower than Ergo | Higher; about 1.27x Haiku in the 5-question set |
| Picker selection quality | Fewer selections; 43% filled by rules | 124/124 selected; 24% filled by rules | Best: requested count met, 0% rule completion |
| Picker latency | 2.0 s average | 4.7 s average | **21.8 s average; 37 s p95; often exceeds 25 s** |
| Cost-cap fit at 1,500/day | Within cap | Within cap | **Worst case about ¥14,000/day, over cap** |
| Operational behavior | Existing default | Existing answer default | Rejects `temperature`; large reasoning output; needs 16k cap and visible waiting state |

## Final decision

1. **Keep Nova 2 Lite as the default** for rewrite, summary, and recommendation.
2. **Keep Ergo opt-in only**, behind its feature flag, separate 150 requests/day cap, 40 s timeout,
   and slower-state indicator. It must fall back safely to Nova. Do not enable it for the default
   recommendation path.
3. **Keep Claude Haiku 4.5 for quality answers.** The evidence supports its latency/cost and saved-
   run quality, not an Ergo default.
4. Do not use Bedrock Gateway or smart routing to bypass this decision; see ADR 0005.

### Registry/defaults check

`services/shared/model-policy.ts` already matches this decision:

- `TASK_DEFAULT_MODEL.rewrite`, `summary`, and `recommendation` are `MODEL_IDS.nova`.
- `TASK_DEFAULT_MODEL.answer` is `MODEL_IDS.haiku`.
- `TASK_DEFAULT_MODEL.ergo` is `MODEL_IDS.ergo`, with `DEFAULT_FEATURE_FLAGS.ergo === false`.
- Ergo has `ERGO_DAILY_REQUEST_CAP = 150`, `ERGO_TIMEOUT_MS = 40000`, a 16,000-token recommendation
  cap, a 4,000-token chat cap, and the registry allowlist rejects arbitrary model IDs.

**No model-policy or test change was needed.** The module's per-call dollar values remain estimates
and must be re-checked against current AWS pricing before any real Bedrock call.

## Limitations and unverified points

- The ask results are offline model/search evaluations, one saved run per question; model output
  and retrieval results vary. The venue material was fetched on 2026-11-25.
- Qualitative comparison was model-assisted, not human review. Citation checks cover citation
  markers, allowed URLs, and HTTP status, not semantic entailment.
- The current pricing pages and Price List API were not re-queried for T-043. The source reports
  that Ergo prices had been checked during the picker work, but Issue #42 did not repeat that
  check. Treat the figures as benchmark inputs, not billing confirmation.
- Billing was not reconciled. Whether a client-cancelled/timed-out call is charged is unconfirmed.
- `global.amazon.ergo-1.0`, an Ergo-default deployment, and extended-timeout concurrency/429
  behavior were not tested.
- No new production calls, deployments, or AWS resources were created for this document.
