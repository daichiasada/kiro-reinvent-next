# ADR 0006: Build the hands-on Navigator with Strands and AgentCore Runtime

- Status: accepted for the T-041 spike; production deployment remains proposed
- Date: 2026-12-11
- Related: re:Invent 2026 announcement map A5/A6, T-041, T-055, T-012

## Context

Requirement R6 says an AWS hands-on answer must use official sources with
citations or say that it does not know. T-055 will add hands-on captures and a
Navigator. Before building UI or infrastructure, T-041 needed to find the
simplest supported agent path and prove that a local prototype can answer one
hands-on question from official-source snippets with citations.

The repository defaults to TypeScript, but the agent service is intentionally
separate from the web/Lambda TypeScript modules. Strands is available in
Python, TypeScript, and a Rust developer preview. AgentCore Runtime supports
code-based agents in those languages and can also run agents built with other
frameworks. The decision must not force a container, a new model gateway, or a
paid deployment just to prove the loop.

## Decision

1. **Use Strands Agents SDK for Python for the spike and the first Navigator
   implementation.**
   - `strands-agents==1.69.0`, Python 3.10+.
   - `Agent`, `@tool`, and `BedrockModel` are documented, installed, and
     exercised in this environment. Python was chosen because it is the
     longest-documented Strands path and has the full feature set needed here.
   - TypeScript (`@strands-agents/sdk`) remains a valid alternative for a
     future implementation, but it was not installed or verified in T-041.
2. **Use Amazon Bedrock with the repository's existing default model and
   region.**
   - `us.amazon.nova-2-lite-v1:0` in `us-west-2`, overridable with
     `NAVIGATOR_MODEL_ID` / `NAVIGATOR_REGION`.
   - The model and US inference profile were confirmed ACTIVE with read-only
     AWS API calls. No model access change was made.
   - Per-call caps: 512 output tokens, 5 s connect timeout, 30 s read timeout,
     one retry attempt. Production must reuse the T-012 model-policy limits.
3. **Keep the first prototype local and offline except for the model call.**
   - Two read-only function tools, `search_official_sources(query)` and
     `get_capture_text(captureId)`, read bundled synthetic JSON fixtures.
   - There is no network, user data, MCP server, or AWS resource in the tools.
   - Answers are Japanese. A guard uses actual tool results: no evidence means
     a Japanese refusal; evidence without citations adds a warning.
4. **Use AgentCore Runtime CodeZip as the T-055 deployment candidate, not a
   container and not AgentCore Instances.**
   - The Runtime entrypoint is
     `BedrockAgentCoreApp` + `@app.entrypoint` + `app.run()`.
   - AgentCore CLI (`@aws/agentcore`, Node.js 20.12+) provides
     `create --template agent-python-strands`, `dev`, `build`, `deploy`, and
     `invoke`. The generated project uses `@aws/agentcore-cdk`.
   - CodeZip is the smallest deployable unit for this agent. Containers are
     unnecessary, and Runtime Instances are a poor cost/complexity fit.
5. **Do not deploy in T-041.**
   - The task forbids production deployment and new paid resources. A
     deployment would create a Runtime/endpoint, S3 artifact, IAM role,
     CloudWatch logs, and possibly Memory/ECR. Cold start, deployed latency,
     and `InvokeAgentRuntime` are therefore unverified.

## Considered alternatives

| Alternative | Why not now |
|---|---|
| TypeScript Strands on Lambda | The repo is TypeScript-first, but this spike needed the most mature Strands path and a clean comparison with AgentCore's documented Python CodeZip template. TypeScript SDK maturity/GA label was not verified; it remains a reasonable T-055 alternative. |
| LangChain/LangGraph/CrewAI on AgentCore | AgentCore supports them, but they add a second framework without improving the two-tool Navigator proof. |
| AgentCore managed harness (config-only) | Attractive for a simple agent, but the spike's goal is Strands + AgentCore and explicit tool/citation control. Revisit if the harness can enforce the same evidence policy and cost caps. |
| AgentCore Runtime Instances | EC2 cost plus management fee is unnecessary for a small, bursty, read-only agent. |
| Container deployment | Adds ECR/CodeBuild/local container requirements. CodeZip is sufficient for pinned Python dependencies. |
| Amazon Web Search on Bedrock / open MCP search | Not needed for the deterministic proof; current-source retrieval and private-note handling need a separate privacy and price review (A10/D1/T-055). |
| Bedrock Knowledge Bases or AWS Context now | Useful production candidates, but creating an index/knowledge source is beyond a local spike. T-055 must compare them against a small reviewed source bundle. |

## Evidence from the spike

- Offline: 11 tests pass; the default runner blocks DNS and outbound
  connections. The Strands loop with a scripted SDK `Model` calls both tools
  and returns a Japanese answer with `[S1]` and `[capture:cap-001]`; a no-match
  question is refused.
- Local Runtime contract: `bedrock-agentcore==1.30.0` imported and
  `BedrockAgentCoreApp` served `/ping` (200) and `/invocations` (cited answer)
  on loopback with the fake model. No AWS resource was created.
- Real Bedrock proof: one successful Strands agent invocation on
  `us.amazon.nova-2-lite-v1:0` in us-west-2 called
  `search_official_sources`, returned a cited Japanese answer, used 3,330
  input + 414 output tokens, and took 4,358 ms. One earlier smoke attempt hit
  the 256-token cap; the default was raised to a still-small 512 tokens.
- Sources and links: `services/agents/README.md`; test evidence:
  `qa/reports/T-041-agentcore-spike.md`.

## Cost and security consequences

- Estimated successful proof cost: **$0.0022374** (conservative in-region
  Nova 2 Lite rates: $0.00033/1K input, $0.00275/1K output). Runtime estimate:
  about **$0.0005/answer** for a 30-second, 1 vCPU/1 GB session with 10 seconds
  active CPU, using the pricing-page Runtime v2 rates. A measured-shaped answer
  is about **$0.00274**. Worst-case 125 answers/day at 4 model turns each and
  8,000 input + 512 output tokens per turn is about **$2.09/day (¥313)**,
  below the ¥10,000/day ceiling. These are estimates; T-055 must re-check
  prices and enforce per-identity counters.
- The tools are read-only, offline, and synthetic. No owner data, secret, AWS
  account ID, access key, or real capture is in the prototype.
- T-055 needs an execution role limited to the chosen model ARNs and log
  writes, inbound IAM/Cognito authentication, server-derived ownership,
  secret masking and editable outgoing capture text, log scrubbing, per-IP
  and per-identity daily caps, and cross-user isolation tests.
- Deployment, cold start, production latency, actual billing, MCP integration,
  and TypeScript remain unverified. They must not be claimed as done.

## Consequences

- The repository now has a concrete, reversible agent spike behind a future
  `navigator` feature flag; the live apps and existing AWS resources are
  untouched.
- The same source/tool contract can move to AgentCore Runtime without a
  rewrite, but T-055 must replace synthetic retrieval and add production
  identity, budget, and deployment controls.
- The model policy and product rules remain authoritative. If the production
  design cannot enforce citations, daily caps, or data isolation, the
  Navigator should stay in local/offline mode rather than ship an unsafe
  answer path.
