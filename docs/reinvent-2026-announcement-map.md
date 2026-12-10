# re:Invent 2026 announcement map

Source research date: 2026-12-10. Source detail and caveats are in the parent issue
`daichiasada/kiro-reinvent#17` and in the research notes used to create this file.

## Important caveats

- AWS What's New RSS only returned the latest 100 items. The dates 2026-11-24 through 11-28 were
  not in the returned feed.
- Keynote recap articles were read, but there are no transcripts or video confirmation. An item
  appearing in a recap is not proof that it was spoken on stage.
- New features for Transcribe, Translate, Polly, Rekognition, Textract, Kendra, Cognito,
  CloudFront, S3 Vectors, and Amazon Location were not found in the fetched range. This means
  "not found in the fetched range", not "not announced".
- Only Ergo's per-token price was confirmed in the fetched article. All other prices must be
  checked on the AWS pricing page before a child issue is implemented.
- Region availability is confirmed only for Ergo and the AgentCore harness.

## Mapping

| ID | Announcement | Target in this repo | Status |
|---|---|---|---|
| A1 | Amazon Ergo open-weight model | Model comparison; optional Ergo mode behind the model-policy module. | Candidate |
| A2 | AgentCore harness supports Ergo | Agent model configuration. | Candidate |
| A3 | Bedrock Gateway and smart routing | Central model access and per-user budgets. | Investigate preview |
| A4 | AgentCore cost visibility | Cost dashboard and alerts. | Candidate |
| A5 | AgentCore Runtime supports Strands Box | Sandboxed agent execution. | Candidate |
| A6 | Strands harness | Hands-on Navigator agent loop. | Candidate |
| A7 | Third-party guardrails in AgentCore policy | Policy layer for agent tools. | Candidate |
| A8 | Claude Managed Agents for Bedrock | Alternative managed-agent runtime. | Investigate preview |
| A9 | New Bedrock console | No app change; developer workflow only. | Not adopted |
| A10 | Web Search on Bedrock | Add current AWS facts to answers; model support and privacy must be confirmed. | Investigate |
| A11 | New models (GPT-6 family, GLM 5.4, Claude Sonnet 5.5 Japan CRIS) | Model comparison. | Investigate |
| A12 | AWS Greenlight | Deterministic policy for agents. | Investigate preview |
| A13 | Kiro Web, Kiro mobile, Kiro Crew, Agent Toolkit, AWS Emulator | Development workflow. | Not a product feature |
| A14 | AWS Quick Kiro integration, shared license, proactive features, Quick Talk | Alternative AI client and report path; Enterprise constraint for MCP. | Investigate |
| A15 | AWS Continuum | Security scanning of dependencies and agents. | Candidate for repo tooling |
| F1 | New AWS Amplify experience | New web shell, auth integration, hosting. | Candidate |
| D1 | AWS Context | Governed knowledge graph for agents and ask. | Candidate |
| O1 | CloudWatch Omni | Cost, latency, and error observability. | Candidate |

## Child-issue checklist

For each adopted announcement, create a child issue with:

- announcement ID and AWS links;
- user-visible benefit;
- architecture impact;
- unit prices and worst-case daily cost;
- region availability;
- feature-flag and rollback plan;
- test evidence;
- link back to `daichiasada/kiro-reinvent#17`.