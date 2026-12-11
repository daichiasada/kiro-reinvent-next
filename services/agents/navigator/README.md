# Hands-on Navigator prototype (`services/agents/navigator`)

> **Status (T-041): local spike, not deployed.** It runs a Strands agent in this
> process, answers one hands-on question from bundled synthetic official-AWS
> source snippets and synthetic captures, and returns Japanese answers with
> citations or a refusal. It has a local AgentCore Runtime entrypoint, but no
> AgentCore Runtime, IAM role, endpoint, memory, Gateway, or other AWS resource
> was created. The only paid calls were two small Amazon Bedrock agent
> invocations during verification (one successful proof and one earlier
> max-token smoke attempt).

## Simplest supported path

- **Agent loop:** Strands Agents SDK for **Python** (`strands-agents==1.69.0`).
  Python 3.10+; this environment used Python 3.11.15 and `uv`.
- **Model:** Amazon Bedrock `us.amazon.nova-2-lite-v1:0` in **us-west-2**.
  `NAVIGATOR_MODEL_ID` can override it. Region is explicitly `us-west-2`
  (`NAVIGATOR_REGION` to override), so an ambient `AWS_REGION` cannot silently
  move the call.
- **Local execution:** Strands is a library; `Agent` runs in this process and no
  deployment is required. The same code can be wrapped in
  `BedrockAgentCoreApp` and run on loopback with `python agentcore_entry.py`.
  The AgentCore CLI also supports `agentcore dev` for a local Runtime.
- **Deployment candidate (T-055):** AgentCore Runtime **CodeZip** (Python 3.13
  in the AWS sample), using `@aws/agentcore` and the generated CDK project.
  Not deployed here by instruction and because it would create billable
  resources.

## Files

| File | Role |
|---|---|
| `data/official_sources.json` | Eight short synthetic excerpts written from official AWS/Strands pages; URLs are real, content is bundled and never fetched at runtime. |
| `data/captures.json` | Two synthetic captures (`cap-001`, `cap-002`). No owner/user data. |
| `tools.py` | `search_official_sources(query)` and `get_capture_text(captureId)` implementations plus the Strands `@tool` wrappers and per-run call log. |
| `guard.py` | Evidence collection, Japanese refusal when no tool evidence exists, and a warning when evidence exists but the answer has no citation. |
| `agent.py` | Japanese system prompt, `BedrockModel` factory with token/timeout caps, Strands loop, usage and conservative cost estimate. |
| `fake_model.py` | Scripted implementation of the SDK `Model` interface for offline tests/demo. It requests both tools and reads tool-result messages. |
| `run_local.py` | Offline demo by default; `--real` performs one Bedrock-backed Strands invocation. |
| `agentcore_entry.py` | Supported AgentCore Runtime entrypoint (`BedrockAgentCoreApp`, `@app.entrypoint`, `app.run()`). Not deployed. `NAVIGATOR_FAKE_MODEL=1` is a test-only switch. |
| `test_navigator.py` | Offline unit/loop/guard/entrypoint tests and one opt-in real Bedrock test. |
| `run_tests.sh` | Offline test runner; blocks DNS and outbound `connect()` in the default tests. |
| `requirements.txt` | Verified SDK versions. |

## Setup

```bash
cd services/agents/navigator
uv venv .venv --python 3.11
uv pip install --python .venv/bin/python -r requirements.txt
```

`.venv/`, `__pycache__/`, `.env`, and local secrets are ignored by the local
`.gitignore`. No AWS account ID, access key, token, or credential is stored in
this directory.

## Offline demo and tests

```bash
./run_tests.sh                 # 11 offline tests + 1 skipped real test
.venv/bin/python run_local.py  # scripted model; no network
```

The offline tests prove:

- source search returns official HTTPS citations, rejects empty/long queries,
  and does not open a socket;
- capture lookup uses only synthetic fixtures and rejects unknown ids;
- the system prompt requires Japanese, citations, tool use, and refusal;
- no evidence replaces a guess with a refusal; evidence without a citation adds
  a warning; a cited answer is preserved; a citation not returned by the tools
  also adds a warning;
- the real Strands `Agent` loop invokes both tools and returns a Japanese answer
  containing `[S1]` and `[capture:cap-001]`;
- a no-match search cannot be turned into an invented next step;
- the AgentCore entrypoint uses the same contract and validates empty/long
  prompts.

### Local AgentCore HTTP contract (no deployment)

Verified on 2026-12-11 with the fake model so this check cost nothing:

```bash
NAVIGATOR_FAKE_MODEL=1 .venv/bin/python agentcore_entry.py
# In another shell (default port 8080):
curl -s http://127.0.0.1:8080/ping
curl -s -X POST http://127.0.0.1:8080/invocations \
  -H 'content-type: application/json' \
  -d '{"prompt":"AgentCore Runtime のローカル確認方法は？"}'
```

During verification port 8080 was occupied by another sandbox service, so the
app was started with `agentcore_entry.app.run(port=8090, host='127.0.0.1')`.
`GET /ping` returned `200 {"status":"Healthy",...}` and `POST /invocations`
returned the cited Japanese answer with `citationStatus: "ok"`. Keep this
unauthenticated local endpoint on loopback only.

## One real Bedrock call

```bash
NAVIGATOR_REAL_BEDROCK=1 NAVIGATOR_REGION=us-west-2 \
NAVIGATOR_MAX_TOKENS=512 NAVIGATOR_TIMEOUT_SECONDS=30 \
  .venv/bin/python -m unittest test_navigator.RealBedrockTests -v
```

This runs **one Strands agent invocation**, which can make a few model turns.
It is skipped in the default offline suite. The environment needs AWS
credentials with `bedrock:InvokeModel` and
`bedrock:InvokeModelWithResponseStream` for the model/inference profile. The
code sets `max_tokens=512`, `temperature=0`, a 5 s connect timeout, a 30 s read
timeout, and one retry attempt.

Verified result (2026-12-11):

| Item | Observed value |
|---|---|
| Model / region | `us.amazon.nova-2-lite-v1:0` / `us-west-2` |
| Tool calls | `search_official_sources` (then final answer) |
| Citation status | `ok` (`[S2]`, `[S3]`, `[S1]` present) |
| Usage (cumulative) | 3,330 input tokens, 414 output tokens |
| Latency | 4,358 ms (agent invocation, after imports) |
| Estimated Bedrock cost | **$0.0022374** (conservative in-region rates below) |
| Cold start | **Not measured** — requires AgentCore Runtime deployment (T-055). |

An earlier smoke attempt with a 256-token cap failed with
`MaxTokensReachedException` before producing a final answer; 512 tokens was
still small and completed successfully. No more than these two real agent
invocations were run.

## Deployment path for T-055 (not executed here)

### What would be deployed

1. Scaffold a code-based project with
   `agentcore create --template agent-python-strands` (Python **CodeZip**
   Runtime). The generated `agentcore/agentcore.json` declares the Runtime and
   `agentcore/aws-targets.json` declares the account/region target; the CLI
   uses `@aws/agentcore-cdk` to provision resources.
2. Put this agent's tools/prompt and `agentcore_entry.py` in the generated
   `app/agent/` location, with pinned Python dependencies. `BedrockAgentCoreApp`
   exposes `POST /invocations` and `GET /ping` on port 8080.
3. `agentcore build && agentcore deploy` uploads the code artifact to S3,
   creates the Runtime and endpoint, and creates the execution role/logging
   resources declared by the generated CDK stack. `agentcore invoke --runtime
   agent --payload '{"prompt":"..."}'` calls it. A container template is the
   alternative when custom OS/dependencies are needed; it adds ECR/CodeBuild,
   so it is not the simplest fit.
4. Put the web/app call behind a `navigator` feature flag and keep T-055's UI
   read-only with respect to user records.

### Why it is not deployed in T-041

The task explicitly forbids production deployment and paid AWS resources
beyond a few Bedrock calls. Deployment would create a Runtime/endpoint, S3
code artifact, IAM role, CloudWatch logs, and possibly Memory/ECR. It also
needs an owner decision on account/region and inbound auth. Runtime cold start
and deployed latency therefore remain **未検証 / 未測定**.

### IAM and secrets needed for T-055

- **Deployer identity:** AgentCore CLI/CDK permissions to create the Runtime,
  endpoint, execution role, S3 artifact, logs, and to assume the CDK bootstrap
  roles (see the CLI `runtime-permissions` documentation). Not exercised here.
- **Runtime execution role:** trust `bedrock-agentcore.amazonaws.com`; allow
  `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` on the
  specific inference-profile/model ARNs; allow CloudWatch Logs writes. If the
  source bundle moves to S3, grant read-only access to that one prefix.
- **Inbound access:** choose IAM/SigV4 or a Cognito-backed AgentCore Identity
  configuration before exposing the endpoint. Do not put a shared API key in
  the web bundle or repository. The caller's owner identity must be derived
  server-side, never from a tool argument.
- **Secrets:** none in this spike. Any future external API credential belongs
  in AgentCore Identity/Secrets Manager, not `.env` committed to git. The
  tools here use no network and therefore need no secret.

### Cost estimate per answer

Verified unit inputs (2026-12-11):

- AWS Price List API, `AmazonBedrock`, model `Nova 2.0 Lite`, `us-west-2`:
  on-demand **input $0.00033 / 1K tokens**, **output $0.00275 / 1K tokens**.
  The `us.` cross-region inference-profile billing line was not separately
  identified, so this estimate deliberately uses the higher in-region rates.
- AgentCore Runtime v2 pricing example: **$0.1276 / vCPU-hour** and
  **$0.0169 / GB-hour**, billed per second. CodeZip artifact storage is S3
  Standard; CloudWatch/ECR/data transfer are extra.

Measured Bedrock cost for the successful proof:

```text
3,330 / 1,000 × $0.00033 + 414 / 1,000 × $0.00275 = $0.0022374
```

Conservative Runtime estimate for one short answer (1 vCPU, 1 GB, 30 s session
with 10 s active CPU):

```text
CPU:    10 s × 1 vCPU × $0.1276 / 3600 = $0.000354
Memory: 30 s × 1 GB   × $0.0169 / 3600 = $0.000141
Runtime total:                           $0.000495
Measured-shaped answer: $0.00224 + $0.00050 ≈ $0.00274 (about ¥0.41)
```

Worst-case guardrail for the future cap (4 model turns per answer, 8,000 input
tokens per turn, 512 output tokens per turn, 500 model turns/day):

```text
answers/day = floor(500 / 4) = 125
Bedrock/answer = 32,000/1000 × $0.00033 + 2,048/1000 × $0.00275 = $0.016192
Runtime/answer (conservative)                                    = $0.000495
Total/answer                                                     = $0.016687
Worst case/day = 125 × $0.016687 = $2.0859 (about ¥313 at ¥150/USD)
```

This is below the owner's ¥10,000/day ceiling. T-055 must enforce the
500-model-turn/day counter per identity and retain per-call token/timeouts. At
500 answers/day instead, the same per-answer worst case is about **$8.34/day**
(about ¥1,251), still below the ceiling, but the cap must be implemented and
verified before launch.

## Exact remaining work for T-055

1. **Real source corpus:** replace the synthetic excerpts with a reviewed
   allowlist of official AWS pages/snippets, recording retrieval date, URL,
   content hash, and update process. Keep citations; do not send private notes
   to a public search service.
2. **Capture integration:** read the owner's hands-on captures through the
   identity-scoped data path; mask secrets/account IDs, show and allow editing
   the exact text before sending, and keep the synthetic fixtures for tests.
3. **Production retrieval:** choose bundled search vs Bedrock Knowledge Bases
   vs AWS Context (D1) vs an AWS-approved MCP source after a data-fit and price
   check. Strands MCP attachment is `Agent(tools=[MCPClient(...)])` with stdio,
   Streamable HTTP, or SSE transport; no MCP server was started in T-041.
4. **AgentCore deployment:** scaffold the CodeZip project, write the CDK diff,
   configure the execution role and inbound auth, deploy to a disposable
   stack first, and keep the `navigator` feature flag.
5. **Guards:** implement per-identity daily model-turn/answer counters, per-IP
   limits, token caps, timeouts, concurrency limits, log scrubbing, and a
   budget alarm; verify the cost arithmetic on the pricing pages again.
6. **Verification:** measure Runtime cold start and p50/p95 latency, token use,
   and actual cost per answer; run API/Playwright tests on phone and PC against
   the deployed app; prove one user cannot read another user's captures; delete
   test users/data afterwards.
7. **Citation UX:** show source links, the warning state, refusal state, and
   editable outgoing text in the UI. Do not silently accept a missing citation.

See `docs/adr/0006-agentcore-navigator.md` and
`qa/reports/T-041-agentcore-spike.md` for the decision record and evidence.

## UI integration point (T-055, local mock only)

The phone/PC hands-on screen lives in `apps/web/src/handson/HandsOnScreen.tsx`
with pure request logic in `apps/web/src/lib/handson/navigator.ts`. It does
**not** call this Python prototype, Bedrock, or AgentCore.

The browser boundary is the `AskNavigator` interface in `navigator.ts`:

```ts
interface AskNavigator {
  ask(request: { kind: 'next' | 'error'; question: string; captureId?: string },
      signal?: AbortSignal): Promise<{
        answer: string;
        sources: { n: number; url: string; title: string }[];
        grounded: boolean;
      }>;
}
```

T-055 ships `MockNavigator` (deterministic fixture answer, no network) and
`StrandsAgentCoreNavigator`, a documented stub that fails before any network
access. A future backend implementation of `AskNavigator` must call the
owner-scoped API (never AgentCore directly from the browser) with the already
masked, 500-character-capped question. That API should then invoke the
Strands agent in `services/agents/navigator/` on AgentCore Runtime and
return the same answer/source shape plus `citationStatus`.

The browser renders only `https://docs.aws.amazon.com/...` source links, shows
a warning when no safe citation exists, and stores the answer in the local
hands-on fixture store (not in the note unless the user taps `メモに追加`).
Real retrieval, identity, caps, and deployment remain the T-055 backend work
listed above.
