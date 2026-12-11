# T-041 — Strands + AgentCore Navigator spike

## What was built and why

T-041 needed the simplest supported way to build the hands-on Navigator with
Strands and Amazon Bedrock AgentCore Runtime, plus a local prototype that
answers one hands-on question from bundled official AWS source snippets with
citations. No production deployment, no paid resource beyond a few Bedrock
calls, and no secrets were allowed.

Files added:

- `services/agents/README.md` — research findings and official links for
  Strands languages/SDKs, AgentCore Runtime deployment model, AgentCore CLI,
  local invocation, MCP tool attachment, model/region, and pricing.
- `docs/adr/0006-agentcore-navigator.md` — decision to use Strands Python +
  Bedrock and an AgentCore CodeZip Runtime candidate for T-055; alternatives,
  consequences, and cost/security notes.
- `services/agents/navigator/`:
  - `data/official_sources.json` — eight synthetic short excerpts with real
    official AWS/Strands URLs; no runtime fetch.
  - `data/captures.json` — two synthetic captures; no user data.
  - `tools.py` — `search_official_sources(query)` and
    `get_capture_text(captureId)` plus Strands `@tool` wrappers and call log.
  - `guard.py` — Japanese refusal with no evidence, warning when evidence
    exists but the answer has no citation, citation extraction.
  - `agent.py` — Japanese system prompt, Strands loop, `BedrockModel` factory
    (explicit us-west-2, model from `NAVIGATOR_MODEL_ID`, 512-token default
    cap, 5 s connect / 30 s read timeouts, one retry), usage and cost estimate.
  - `fake_model.py` — scripted SDK `Model` used offline; requests both tools
    and derives citations from tool-result messages.
  - `agentcore_entry.py` — documented `BedrockAgentCoreApp` /
    `@app.entrypoint` / `app.run()` shape; not deployed;
    `NAVIGATOR_FAKE_MODEL=1` test switch.
  - `run_local.py` — offline demo or `--real` one-shot Bedrock proof.
  - `test_navigator.py`, `run_tests.sh` — offline tests plus one opt-in real
    Bedrock test.
  - `requirements.txt`, `.gitignore`, `README.md` — pinned verified SDK
    versions (`strands-agents==1.69.0`, `bedrock-agentcore==1.30.0`), local
    secret/venv ignores, setup/deploy/cost/T-055 notes.
- `.kiro/specs/reinvent-next-foundation/tasks.md` — T-041 marked `[x]` with a
  completion note. No other task checkbox was changed.

Why this shape: Strands is a library, so the same `Agent` object runs locally
and inside AgentCore Runtime. Two read-only local tools make the prototype
deterministic and prevent it from browsing or reading private data. Citation
and refusal are enforced from actual tool calls, not only prompt wording.

## Verification

Target: **local only**, except for the explicitly gated Bedrock inference
calls. No AWS resource was created.

### Offline suite

Command:

```bash
cd services/agents/navigator && ./run_tests.sh
```

Result: **12 tests run, 11 passed, 1 skipped** (the real Bedrock test is
opt-in); exit 0. The default tests patch DNS and outbound `connect()` and fail
if either is attempted.

Tests:

1. `ToolTests.test_source_search_returns_official_citations_without_network`
   — 1–3 results, `S<n>` ids, HTTPS URL and citation text.
2. `ToolTests.test_source_search_rejects_empty_and_long_queries`.
3. `ToolTests.test_capture_tool_uses_only_bundled_synthetic_captures` —
   `cap-001` returns synthetic text; an unknown id fails without reading a
   real store.
4. `CitationGuardTests.test_system_prompt_requires_japanese_citations_and_refusal`.
5. `CitationGuardTests.test_no_evidence_refuses_instead_of_guessing`.
6. `CitationGuardTests.test_evidence_without_citation_adds_warning`.
7. `CitationGuardTests.test_citation_is_preserved`.
8. `CitationGuardTests.test_citation_not_returned_by_tools_adds_warning`.
9. `StrandsAgentTests.test_fake_model_calls_both_tools_and_final_answer_has_citations`
   — real Strands loop, three model turns, tool order
   `search_official_sources` → `get_capture_text`, `citationStatus=ok`,
   `[S1]` and `[capture:cap-001]` in the Japanese answer.
10. `StrandsAgentTests.test_no_matching_source_is_refused_even_if_model_guesses`
    — no matching source replaces the model's guess with the refusal.
11. `AgentCoreEntryTests.test_entrypoint_uses_the_same_agent_contract_with_fake_model`
    — same tools/citations through the deployment entrypoint, invalid and
    over-long prompts rejected.
12. `RealBedrockTests.test_one_strands_agent_invocation_through_bedrock` —
    skipped unless `NAVIGATOR_REAL_BEDROCK=1`.

### Local AgentCore Runtime HTTP contract (fake model)

`bedrock_agentcore==1.30.0` was installed and imported. The app was started
with `agentcore_entry.app.run(port=8090, host='127.0.0.1')` because port 8080
was occupied by another sandbox service:

- `GET /ping` → `200 OK`, `{"status":"Healthy","time_of_last_update":...}`.
- `POST /invocations` with a Japanese question → `citationStatus: "ok"`,
  `toolCalls: ["search_official_sources", "get_capture_text"]`, `mode:
  "fake"`, and a cited Japanese answer including `[S1]`, `[S2]`, and
  `[capture:cap-001]`.

This verifies the documented Runtime HTTP contract without deploying. It does
not verify `agentcore create/build/deploy`, IAM, or `InvokeAgentRuntime`.

### One real Strands + Bedrock proof

Command:

```bash
NAVIGATOR_REAL_BEDROCK=1 NAVIGATOR_REGION=us-west-2 \
NAVIGATOR_MAX_TOKENS=512 NAVIGATOR_TIMEOUT_SECONDS=30 \
  .venv/bin/python -m unittest test_navigator.RealBedrockTests -v
```

Result: **pass**. One Strands agent invocation called
`search_official_sources`, then returned a Japanese answer with citations
`[S2]`, `[S3]`, and `[S1]` and `citationStatus=ok`.

| Measurement | Value |
|---|---|
| Model | `us.amazon.nova-2-lite-v1:0` |
| Region | `us-west-2` |
| Tool calls | `search_official_sources` |
| Input tokens (cumulative) | 3,330 |
| Output tokens (cumulative) | 414 |
| Agent latency after imports | 4,358 ms |
| Estimated Bedrock cost | $0.0022374 |
| Citation status | `ok` |

The answer described `agentcore create --template agent-python-strands`,
`agentcore dev` (including `--mode browser`), `agentcore build`,
`agentcore deploy`, `agentcore invoke`, CodeZip/no-container prerequisites, and
the `/invocations` + `/ping` contract, with source ids. No capture was
referenced because the question did not ask about a capture.

An earlier smoke attempt with a 256-token output cap failed with
`MaxTokensReachedException`; its exact token usage was not captured. The cap
was raised to 512 (still small) and the successful proof above was run. These
were the only real agent invocations.

## What was not verified

- **AgentCore Runtime deployment**: no `agentcore create`, `build`, `deploy`,
  `InvokeAgentRuntime`, Runtime/endpoint, execution role, CDK diff, CloudWatch
  log, Memory, Gateway, or ECR resource. Deployment is T-055 work.
- **Cold start**: not measured. The 4,358 ms is a local agent invocation after
  imports, not a Runtime cold start. Deployed p50/p95 latency is also unknown.
- **AgentCore CLI execution**: commands, template, and GA status were verified
  from AWS docs/What's New, but the CLI was not installed/executed.
- **MCP**: Strands `MCPClient` API and stdio/Streamable HTTP/SSE support were
  documented; no MCP server was started and no MCP tool call was made.
- **TypeScript**: official Strands TypeScript SDK/package was confirmed; it
  was not installed or executed. Python was used for the proof.
- **Production retrieval**: synthetic snippets are not a live official-doc
  corpus, and the capture is not a real hands-on record. No retrieval
  freshness, relevance quality, or source-update pipeline was evaluated.
- **Auth/data isolation**: no Cognito identity, inbound IAM/JWT, per-user
  prefix, or cross-user AWS test. The design requires server-derived identity
  in T-055.
- **Billing**: the successful call's cost is arithmetic from published unit
  prices, not a line item in an AWS bill. The failed smoke call's exact usage
  is unknown. No Runtime billing was incurred.
- **Phone/PC UI**: T-041 has no UI. T-055 must add and test the UI.

## Data safety / cost / remaining risks

- All source/capture fixtures are synthetic and bundled. Tools do not open a
  socket, call AWS, read user data, or write files. The default tests enforce
  no DNS/outbound connect. No secrets, account IDs, access keys, real tokens,
  or `.env` files are committed. `.venv/`, `__pycache__`, and `.env*` are
  ignored locally.
- No new AWS resource was created; infrastructure cost is $0. Successful
  Bedrock proof: **$0.0022374**. The failed 256-token smoke attempt is
  estimated at roughly **$0.0018** assuming similar input (exact usage
  unknown), so total estimated Bedrock spend is **under $0.005 (under ¥1)**.
- Cost estimate per answer and daily worst case is documented in
  `services/agents/navigator/README.md`:
  - measured-shaped answer: about **$0.00274** including Runtime estimate;
  - conservative guardrail: 4 model turns/answer, 8,000 input + 512 output
    tokens/turn, 500 model turns/day → 125 answers/day → about
    **$2.09/day (¥313)**, below the ¥10,000/day ceiling.
  - Prices must be re-checked before T-055; the `us.` inference-profile
    billing line was not separately identified, so higher in-region rates
    were used.
- Residual risks for T-055:
  - synthetic retrieval could be mistaken for a current official corpus;
  - prompt/tool errors could produce a plausible but unsupported next step if
    the evidence guard is bypassed;
  - real captures may contain secrets or private context and must be masked,
    owner-reviewed, and identity-scoped before any model call;
  - local in-process tools do not prove IAM, inbound auth, log scrubbing, or
    cross-user isolation in a deployed Runtime;
  - daily counters, per-IP limits, concurrency, and billing alarms do not yet
    exist;
  - cold start and actual Runtime cost are unmeasured.

## Exact remaining work for T-055

1. Build the reviewed official-source corpus (allowlist, retrieval date,
   content hash, update process) or select Bedrock Knowledge Bases / AWS
   Context / an approved MCP source after price and data-fit checks.
2. Wire hands-on captures through the existing Cognito identity ID and owner
   data path; mask secrets/account IDs, show/edit exact outgoing text, and
   keep synthetic fixtures for tests.
3. Scaffold the AgentCore CodeZip project, review `cdk diff`, configure the
   least-privilege execution role and inbound IAM/Cognito auth, and deploy
   only to a disposable stack first behind the `navigator` feature flag.
4. Implement per-identity daily model-turn/answer counters, per-IP limits,
   token caps, timeouts, concurrency limits, log scrubbing, and budget alerts.
5. Measure Runtime cold start, p50/p95 latency, token use, and actual cost per
   answer; re-check model/Runtime prices and update the cost arithmetic.
6. Add phone/PC UI for sources, warnings, refusal, and editable outgoing text;
   add API/Playwright tests against the deployed app and prove one user
   cannot read another user's captures. Clean up test users/data.
7. If MCP is adopted, attach it via Strands `MCPClient` (stdio/Streamable
   HTTP/SSE), review the data leaving the process, and test the exact same
   citation/refusal policy.

The decision, official links, and full cost arithmetic are in
`services/agents/README.md`, `services/agents/navigator/README.md`, and
`docs/adr/0006-agentcore-navigator.md`.
