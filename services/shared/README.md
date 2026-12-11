# Shared services

## Model policy (`model-policy.ts`)

`model-policy.ts` is the single source of truth for model IDs, per-task defaults,
timeouts, output-token caps, daily request caps, feature flags, and cost estimates.
Views and services must call this module; they must not hard-code a model ID or
call Bedrock directly.

> **Status (T-012): this module is not yet wired to any AWS call.** It is pure
> TypeScript and is only exercised by local unit tests. No Bedrock client, Lambda,
> API, or deployment references it yet. Prices below are estimates (未確認), not
> verified AWS prices.

### Model registry

| Key | Model ID | Role | Timeout | Output tokens | Daily cap | Est. USD/call | Feature flag | Opt-in only |
|---|---|---|---|---|---|---|---|---|
| `nova` | `us.amazon.nova-2-lite-v1:0` | Default | 15 s | 1,200 | 500 | $0.001 | `nova` (on) | No |
| `haiku` | `us.anthropic.claude-haiku-4-5-20251001-v1:0` | Optional quality | 20 s | 1,600 | 300 | $0.002 | `haiku` (on) | No |
| `ergo` | `us.amazon.ergo-1.0` | Opt-in | 40 s | 4,000 chat / 16,000 recommendation | 150 | $0.02 | `ergo` (off) | Yes |

### Per-task defaults

| Task | Default model |
|---|---|
| `rewrite` | `us.amazon.nova-2-lite-v1:0` |
| `answer` | `us.anthropic.claude-haiku-4-5-20251001-v1:0` |
| `summary` | `us.amazon.nova-2-lite-v1:0` |
| `recommendation` | `us.amazon.nova-2-lite-v1:0` |
| `ergo` | `us.amazon.ergo-1.0` (only when the `ergo` feature flag is enabled; otherwise falls back to Nova) |

### API

- `selectModel(task, { featureFlags, requestedModelId })` — returns the model
  plus effective timeout, output-token cap, daily cap, and estimated price.
  Unknown client model IDs throw; known-but-disabled models fall back to Nova
  with a `fallbackReason`.
- `enforceDaily(task, usedToday)` — returns `allowed: true` with the remaining
  count, or `allowed: false` with `reason: 'daily-cap-exceeded'` and a fallback
  model. Ergo uses its separate 150/day cap.
- `estimateDailyCost(task, requests)` — returns estimated USD for the task's
  default model.
- `assertAllowed(modelId)` — allowlist guard used by the model picker / ERGO
  mode pattern; throws on arbitrary client-provided IDs.

### Cost note

Worst-case daily estimates using the caps above (estimates only, 未確認):

```text
Nova:  500 requests/day × $0.001 = $0.50/day
Haiku: 300 requests/day × $0.002 = $0.60/day
Ergo:  150 requests/day × $0.02  = $3.00/day
Total:                            $4.10/day (about ¥615 at ¥150/USD)
```

This is below the owner's ¥10,000/day ceiling, but the unit prices and exchange
rate are assumptions and must be re-checked on the AWS pricing page before any
real Bedrock call is enabled. The guards that bound cost are the per-model daily
caps, per-call output-token caps, and timeouts in the registry.

### Tests

```bash
npm run check        # node --test services/shared/model-policy.test.mjs
npm run typecheck    # tsc --noEmit
```

The tests use only `node:test` and `node:assert`; no test framework is installed.
