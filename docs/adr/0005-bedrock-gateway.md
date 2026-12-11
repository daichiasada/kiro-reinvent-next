# ADR 0005: Do not depend on Amazon Bedrock Gateway yet

- Status: accepted (no-go for production and for the current architecture)
- Date: 2026-12-11
- Task: T-042
- Announcement: A3 in `docs/reinvent-2026-announcement-map.md`
- Parent: [daichiasada/kiro-reinvent#17](https://github.com/daichiasada/kiro-reinvent/issues/17)

## Context

`services/shared/model-policy.ts` is the only model-access abstraction. It owns the model allowlist,
per-task defaults, timeouts, token caps, daily counters, fallback, and cost estimates. Current
defaults are Nova 2 Lite for rewrite/summary/recommendation, Claude Haiku 4.5 for quality answers,
and opt-in Ergo. The production app measured in T-043 uses direct Amazon Bedrock Converse /
ConverseStream calls; the session picker also uses tool use with a forced tool choice.

This ADR evaluates the re:Invent 2026 Amazon Bedrock Gateway and smart routing announcement. **We
have no preview enrollment or access, and no Gateway, router, log bucket, or other AWS resource was
created for this evaluation.**

## Sources checked (2026-12-11)

- AWS What's New: [Amazon Bedrock Gateway and smart routing are now available in gated preview](https://aws.amazon.com/about-aws/whats-new/2026/12/amazon-bedrock-gateway-smart-routing-gated-preview/)
- AWS product pages: [Amazon Bedrock Gateway](https://aws.amazon.com/bedrock/gateway/) and
  [Smart routing in Amazon Bedrock](https://aws.amazon.com/bedrock/smart-routing/)
- Amazon's official news article: [Amazon Bedrock adds tools to control and lower AI costs](https://www.aboutamazon.com/news/aws/amazon-bedrock-gateway-smart-routing-reduced-ai-costs)
- Existing Bedrock docs were searched for a Gateway/smart-routing model, Region, and price matrix.
  No public page for these new preview capabilities was found. The existing
  [intelligent prompt routing](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-routing.html)
  document describes a different, older feature and is not evidence for this preview.

## Findings

| Question | Finding | Confidence |
|---|---|---|
| Access | Both capabilities are in **gated preview for select customers**. Enrollment must be requested through the product pages. This repository has no approved access. | Confirmed |
| Gateway purpose | A managed control point for model access, per-caller identity, budgets, fallback models, and observability. It supports models in Bedrock and supported external providers using the customer's credentials. | Confirmed from What's New/product page |
| Per-user budgets | Dollar limits can be set per user, group, or IAM role and are enforced **before a request reaches a model**. Retries stay within budget, the response shows remaining budget, and limit changes are recorded in CloudTrail. The news article also says Bedrock can alert an administrator or stop Bedrock spend in the associated account. | Confirmed |
| Request logging | Each request is recorded in **the customer's own S3 bucket with caller, model, and cost**. CloudWatch, OpenTelemetry, and CloudTrail are also available. The announcement does not say whether prompt/response bodies are included. | Caller/model/cost confirmed; payload fields and log cost 未確認 |
| Smart-routing models | **In the gated preview, smart routing works with Anthropic and OpenAI models only.** It routes within a model family. It does not currently cover Amazon Nova or Ergo. | Confirmed by the official Amazon news article |
| Gateway models | What's New says the gateway can route to Amazon Bedrock models or supported external providers. This suggests Nova/Ergo could be allowed by gateway policy, but the exact model/Region allowlist is not published. | Partially confirmed; exact list 未確認 |
| Regions | Neither the What's New page nor the product/news pages list preview Regions. **us-west-2 availability is unconfirmed.** | 未確認 |
| Price | No price for Gateway or smart routing is published in the sources checked. Model token charges are separate. The 40–50% lower inference cost is an AWS early result for always using the most capable model in a family, not a measured saving for this app. | Feature price and our net saving 未確認 |
| Direct Converse / ConverseStream | The Gateway page says applications keep using **Anthropic and OpenAI SDKs** and coding tools after pointing at the gateway endpoint. The smart-routing page says you replace a model ID with a router ID. Neither page confirms the AWS SDK `Converse`/`ConverseStream` API used by this repository, streaming event parity, or error/timeout behavior through the gateway. | 未確認 |
| Forced tool use | No public statement confirms `toolChoice` / forced tool use, tool-result turns, prompt-cache accounting, or the `temperature` restrictions we handle for Ergo. This matters because the picker depends on forced tool use and the ask path depends on ConverseStream. | 未確認 |
| Identity fit | Gateway can use IAM, Okta, or Entra ID and can tie a request to a person when the app passes the user's sign-in. Our model calls run from Lambda; passing the end user's identity through that server-side path, rather than attributing every call to one Lambda role, is not documented for our design. | 未確認 |

## Fit against the current architecture

- **Smart routing does not cover the default model.** Our rewrite/recommendation path uses Nova 2
  Lite. A router limited to Anthropic and OpenAI families cannot replace that default without
  changing the model policy and re-running the T-043 evaluation.
- **The useful governance features overlap with code we already have.** Model allowlisting,
  per-day caps, Ergo opt-in, fallback, timeouts, and cost estimates are enforced in
  `model-policy.ts`. Gateway would add managed per-user dollar budgets and central S3 request logs,
  but it would also put a gated dependency on every inference call.
- **Compatibility is unproven.** An Anthropic/OpenAI-SDK-compatible endpoint is not evidence that
  our direct AWS SDK ConverseStream code or forced tool use works unchanged. A router that changes
  the answering model per request also complicates the fixed-model quality, latency, and cost
  measurements in `docs/model-comparison.md`.
- **Cost gate cannot be passed.** The feature price, Region, quotas, and log-storage cost are
  unknown. Under the repository rule, an unknown worst-case cost means no production adoption.

## Recommendation

**No-go for now. Do not make production or the target architecture depend on Bedrock Gateway or
smart routing. Keep `services/shared/model-policy.ts` as the model-access abstraction.** Do not add
Gateway/router resources to CDK, and do not change the model defaults or fallbacks for this
announcement.

This is a reversible decision, not a rejection of the feature. Re-evaluate only when all of the
following are true:

1. We have GA, or approved preview access with terms that permit the intended experiment, in
   **us-west-2**.
2. Gateway and smart-routing prices are published and the worst-case daily arithmetic, including
   S3 logs and model tokens, is below ¥10,000/day with an enforcing cap.
3. A disposable, synthetic-data test proves direct Converse/ConverseStream behavior, streaming
   events, timeouts/errors, prompt-cache accounting, fallback, and **forced tool use** with the
   same semantics as the current code.
4. If smart routing is desired, it supports the models we actually use (Nova 2 Lite and/or Ergo),
   or we deliberately approve a separate Anthropic/OpenAI-only router with a new evaluation.
5. End-user budget attribution from our Lambda path, budget-exhaustion behavior, log fields and
   privacy, IAM/KMS/S3 retention, and rollback are documented.

If access is granted before GA, the only acceptable experiment is shadow-mode evaluation on
synthetic prompts behind a disabled-by-default flag, with no private notes, no production traffic
dependency, and the app deleted/disabled after the test.

## Consequences

- The model policy, daily caps, Ergo opt-in, and direct Bedrock calls remain unchanged.
- No Gateway resources, preview requests, log buckets, or production dependencies were added.
- The main unverified items are price, Regions, exact model list for Gateway, Converse/forced-tool
  compatibility, end-user identity propagation, and log payload contents.
