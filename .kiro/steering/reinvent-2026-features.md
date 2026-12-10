---
inclusion: always
---

# Adopt re:Invent 2026 features where they fit

This repository exists to adopt features announced at AWS re:Invent 2026, as requested in
`daichiasada/kiro-reinvent` Issue #17.

## Rules

1. **Prefer the new capability** when it naturally improves the product. Check the announcement map
   in `docs/reinvent-2026-announcement-map.md` before inventing a different solution.
2. **Do not use compute services for their own sake.** EC2, container platforms, and instance-type
   changes are out of scope unless a feature clearly requires them.
3. **Do not force a fit.** If an announcement is unrelated or would make the product worse, record
   "not adopted" with the reason. This is a valid outcome.
4. **Cost gate:** no service may have a plausible worst case above about ¥10,000 per day. The child
   issue must show the arithmetic and the enforcement mechanism before adoption.
5. **Evidence first.** Use AWS public What's New, AWS News Blog posts, documentation, and pricing.
   Images or transcripts provided by the owner are also valid input. Mark anything uncertain as
   未確認 (unverified). Never claim that a feature was announced on stage if it was only seen in
   a feed.
6. **One child issue per announcement.** Map it to the announcement ID in
   `docs/reinvent-2026-announcement-map.md`. Include a link back to parent Issue #17.
7. **Feature flags.** Every new AWS integration behind a flag that can be disabled without a deploy.

## Working candidates

| ID | Announcement | Target |
|---|---|---|
| A3 | Bedrock Gateway and smart routing | Model access, per-user limits, and cost control; investigation only until the preview terms and price are known. |
| A1 | Amazon Ergo | Compare against the default model on the real ask and recommendation sets before considering a default change. |
| D1 | AWS Context | A governed AWS knowledge source for the Navigator or ask feature; check data-source fit and price first. |
| F1 | New AWS Amplify | New web shell and data layer in this repository. |
| A5/A6 | Strands and AgentCore | Agent service for the Navigator and report-writing workflows. |
| O1 | CloudWatch Omni / AI cost visibility | Cost and latency dashboards with alerts. |
| A10 | Web Search on Bedrock | Investigate only; supported models and privacy must be confirmed. |

## Not adopted by default

- Compute-only announcements.
- Services that do not fit the app's data or user needs.
- Anything whose worst-case cost is unknown or over the daily cap.
- Any service that would make the live `kiro-reinvent` apps depend on this experimental repository.