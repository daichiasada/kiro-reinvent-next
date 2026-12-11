# Agents service (`services/agents`)

T-041 research and the local Navigator prototype. Research date: **2026-12-11**.
Announcement mapping: **A5/A6** in
[`docs/reinvent-2026-announcement-map.md`](../../docs/reinvent-2026-announcement-map.md)
(AgentCore Runtime / Strands). Decision: [`docs/adr/0006-agentcore-navigator.md`](../../docs/adr/0006-agentcore-navigator.md).
Prototype details and test evidence:
[`navigator/README.md`](./navigator/README.md) and
[`qa/reports/T-041-agentcore-spike.md`](../../qa/reports/T-041-agentcore-spike.md).

## Executive finding

The simplest supported path is:

1. **Strands Agents SDK for Python** (`pip install strands-agents`) defines the
   model-driven agent loop and two local function tools.
2. Run it **locally as a plain Python object** for development. Strands is a
   library, not a hosted control plane.
3. For managed execution, wrap the same code in the **AgentCore Python SDK**
   (`bedrock_agentcore.runtime.BedrockAgentCoreApp`) and deploy a **CodeZip
   Runtime** with the **AgentCore CLI** (`@aws/agentcore`).
4. Use `agentcore dev` to exercise the Runtime contract locally before any
   deployment; `agentcore deploy` is a separate, billable step and was not run
   in T-041.

## Research findings and official links

### 1. Strands Agents SDKs and languages

| Question | Finding | Evidence |
|---|---|---|
| Which languages? | **Python, TypeScript, and a Rust developer preview** are documented. The feature matrix lists Agent creation/invocation, streaming, structured output, Amazon Bedrock, custom function tools, MCP, and hooks in Python and TypeScript. Rust has a narrower preview surface. | [Strands get started](https://strandsagents.com/docs/user-guide/sdk/quickstart/overview/) |
| Python install/API | `pip install strands-agents`; `from strands import Agent, tool`; `@tool` uses the function docstring/type hints; `Agent(tools=[...])`; Amazon Bedrock is the default provider. Python 3.10+. | [Python quickstart](https://strandsagents.com/docs/user-guide/sdk/quickstart/python/) |
| TypeScript install/API | `npm install @strands-agents/sdk zod`; Node.js 22+; `new Agent({ tools: [letterCounter] })`; `agent.invoke(prompt)`; custom tool schemas use Zod. | [TypeScript quickstart](https://strandsagents.com/docs/user-guide/sdk/quickstart/typescript/) |
| TypeScript maturity | AWS announced TypeScript support in **preview** in December 2025. Current docs have a complete quickstart; the current GA/preview label was **not verified (未確認)**, so the spike uses the more mature Python SDK. | [AWS What's New: TypeScript support (preview)](https://aws.amazon.com/about-aws/whats-new/2025/12/typescript-strands-agents-preview/) |
| Amazon Bedrock options | `BedrockModel(model_id=..., max_tokens=..., temperature=..., region_name=..., boto_client_config=...)`; credentials use boto3 resolution. Required actions are `bedrock:InvokeModelWithResponseStream` and `bedrock:InvokeModel`. | [Strands Amazon Bedrock provider](https://strandsagents.com/docs/user-guide/concepts/model-providers/amazon-bedrock/) |

**Verification in this environment:** `strands-agents==1.69.0` installed into an
ignored `.venv`; `Agent`, `tool`, `BedrockModel`, and the abstract `Model`
interface were imported and exercised. The exact `BedrockModel` signature and
`BedrockConfig` keys (`max_tokens`, `model_id`, `temperature`, `streaming`, etc.)
were inspected from the installed package rather than guessed.

### 2. Amazon Bedrock AgentCore Runtime deployment model

| Question | Finding | Evidence |
|---|---|---|
| What is the Runtime? | A serverless, framework-agnostic runtime with isolated sessions; it accepts Strands and other frameworks and exposes agent code over HTTP (JSON or SSE). | [Strands → AgentCore deployment](https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_bedrock_agentcore/) and [Agent interfaces](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/develop-agents.html) |
| Runtime HTTP contract | `POST /invocations` goes to the `@app.entrypoint` function; `GET /ping` is an automatic health check returning 200. `app.run()` starts on `0.0.0.0:8080`. | [AWS HTTP protocol sample](https://github.com/awslabs/agentcore-samples/blob/main/01-features/02-host-your-agent/01-runtime/01-hosting-agents/01-http-protocol/README.md) |
| Exact Python wrapper | `from bedrock_agentcore.runtime import BedrockAgentCoreApp`, `app = BedrockAgentCoreApp()`, `@app.entrypoint def agent_invocation(payload, context): ...`, then `app.run()`. | [Use any agent framework](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/using-any-agent-framework.html) |
| Deployment choices | **CodeZip/direct code** for simple Python (S3 artifact, no container engine for the `agent-python-strands` template) or **container** for custom OS/dependencies (ECR/CodeBuild). Runtime also offers microVMs (consumption) and Instances (EC2 + management fee); the spike considers only microVMs + CodeZip. | [AgentCore pricing](https://aws.amazon.com/bedrock/agentcore/pricing/), [CLI quickstart](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-get-started-cli.html) |
| SDKs | AgentCore SDKs exist for **Python, TypeScript, and Rust**. Python supports Runtime, Memory, Identity, Gateway, Policy, Evaluations, config bundles, payments, and built-in tools; TypeScript supports Runtime, Memory, Identity, and built-in tools. | [Agent interfaces](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/develop-agents.html) |
| Control plane vs data plane | AWS SDK/CLI creates the Runtime/endpoint (`CreateAgentRuntime` etc.); clients invoke with `InvokeAgentRuntime`. | [Agent interfaces](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/develop-agents.html) |

### 3. AgentCore CLI and local invocation

- CLI is the Node.js package **`@aws/agentcore`**, requires **Node.js 20.12+**,
  and provides `create`, `dev`, `build`, `deploy`, `invoke`, and `status`.
  `agentcore create --template agent-python-strands` creates a Python CodeZip
  Runtime. It provisions through `@aws/agentcore-cdk`.
  Sources: [Agent interfaces](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/develop-agents.html),
  [CLI quickstart](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-get-started-cli.html),
  [CLI v1.0 GA What's New](https://aws.amazon.com/about-aws/whats-new/2026/10/amazon-bedrock-agentcore-cli-version-1-0-available/).
- **Yes, local invocation works without deployment.** `agentcore dev` runs the
  project Runtime locally (headless by default; `--mode browser` opens Agent
  Inspector). The CodeZip template does not require Docker/Podman/Finch; a
  container engine is only for the container template.
  Source: [Runtime CLI quickstart](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-get-started-cli.html).
- The AWS sample explicitly says the local endpoint is unauthenticated and
  should stay on loopback. Local inference still uses Bedrock and incurs model
  charges.
  Source: [AgentCore getting-started sample](https://github.com/awslabs/agentcore-samples/tree/main/00-getting-started).
- **T-041 verification:** the CLI itself was not installed or scaffolded (to
  avoid generating a second project and cloud resources). Instead, the exact
  documented `bedrock-agentcore==1.30.0` runtime SDK was installed and
  `agentcore_entry.app.run(port=8090, host='127.0.0.1')` was exercised:
  `/ping` returned 200 and `/invocations` returned a cited answer using the
  fake model. This proves the Runtime HTTP contract locally, not the CLI
  deploy path. CLI deployment remains **未検証**.

### 4. Attaching MCP tools

Strands has first-class MCP support in Python and TypeScript. In Python:

```python
from mcp import stdio_client, StdioServerParameters
from strands import Agent
from strands.tools.mcp import MCPClient

mcp_client = MCPClient(lambda: stdio_client(
    StdioServerParameters(command="uvx", args=["awslabs.aws-documentation-mcp-server@latest"])
))
agent = Agent(tools=[mcp_client])
```

- Managed integration passes the `MCPClient` in `tools=[...]` and lets Strands
  manage the lifecycle. Transports: **stdio**, **Streamable HTTP**, and **SSE**.
  Multiple MCP clients can be combined.
- Source: [Connect your agent to MCP tools](https://strandsagents.com/docs/user-guide/sdk/tools/mcp-tools/).
- T-041 deliberately did **not** start an MCP server or send hands-on text to
  it. The prototype uses two local function tools so it is deterministic and
  offline. An AWS-approved MCP documentation server is a T-055 candidate only
  after source-fit, privacy, and cost review.

### 5. Models and region (`us-west-2`)

| Check | Result | Evidence |
|---|---|---|
| Model ID | `amazon.nova-2-lite-v1:0` is **ACTIVE** in `us-west-2` via `GetFoundationModel`; input TEXT/IMAGE/VIDEO, output TEXT, streaming supported. | AWS CLI read-only call on 2026-12-11; [Nova 2 Lite model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html) |
| Inference profile | `us.amazon.nova-2-lite-v1:0` is **ACTIVE** (`US Amazon Nova 2 Lite`) via `ListInferenceProfiles` in `us-west-2`. | AWS CLI read-only call on 2026-12-11. |
| Model capabilities | 1M-token context, 64K max output, Converse and Invoke through `bedrock-runtime`. The spike caps each response at 512 tokens. | [Nova 2 Lite model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html) |
| AgentCore region | US West (Oregon) is listed for Runtime microVMs V1, V2 ARM64, V2 x86_64, Memory, Gateway, Identity, built-in tools, Observability, Policy, Evaluations, and harness. | [AgentCore supported Regions](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html) |
| Runtime v2 default | The new Runtime is the default in US West (Oregon) and other listed Regions. | [What's New: new Runtime default](https://aws.amazon.com/about-aws/whats-new/2026/11/new-agentcore-runtime-default/) |

The model policy in `services/shared/model-policy.ts` already uses
`us.amazon.nova-2-lite-v1:0` as its default and caps Nova at 500 requests/day.
T-041 does not change that module; a future deployed agent must reuse its
limits rather than define a second policy.

### 6. Pricing basics (verified inputs)

**AgentCore Runtime** ([official pricing page](https://aws.amazon.com/bedrock/agentcore/pricing/)):

- Consumption pricing, per second, with a 1-second minimum and 128 MB minimum
  memory for microVMs. Runtime v2 pricing examples use **$0.1276/vCPU-hour +
  $0.0169/GB-hour**. CPU scales to zero during I/O wait; idle memory is
  reclaimed in Runtime v2.
- CodeZip artifacts are billed at S3 Standard rates; container deployment adds
  ECR storage. CloudWatch telemetry, network transfer, Memory, Gateway,
  Identity, Policy, and Evaluations are separate line items.
- Runtime Instances are EC2 cost plus a management fee and are **not adopted**
  for this small Navigator.

**Nova 2 Lite on Bedrock** (AWS Price List API query, 2026-12-11,
`AmazonBedrock`, model `Nova 2.0 Lite`, `regionCode=us-west-2`):

| Usage type (on-demand) | Published unit price |
|---|---|
| Input tokens, in-region | **$0.00033 / 1K tokens** ($0.33 / 1M) |
| Output tokens, in-region | **$0.00275 / 1K tokens** ($2.75 / 1M) |
| Input tokens, cross-region-global line | $0.00030 / 1K tokens |
| Output tokens, cross-region-global line | $0.00250 / 1K tokens |

The `us.` inference-profile billing line was not separately identified, so the
prototype and estimates use the **higher in-region rates**. Prices are inputs to
re-check before T-055, not constants.

**Observed T-041 cost:** one successful proof used 3,330 input + 414 output
tokens = **$0.0022374** at those rates and took **4,358 ms**. One earlier
256-token smoke attempt hit the output cap; its exact usage was not captured
(estimated at roughly $0.0018 with the same input assumption). No Runtime,
ECR, S3, Memory, Gateway, or other resource was created, so the observed
infrastructure cost is **$0**.

Per-answer and worst-case daily arithmetic is in
[`navigator/README.md`](./navigator/README.md#cost-estimate-per-answer).

## What was not verified

- **AgentCore Runtime deployment:** no `agentcore create/build/deploy`, no
  `InvokeAgentRuntime`, no Runtime endpoint, no IAM execution role, no
  CloudWatch logs, no cold-start or deployed-latency measurement. These require
  a disposable stack in T-055.
- **AgentCore CLI scaffold:** only the documented commands were researched.
  The runtime SDK's local HTTP server was verified instead. CLI version and
  GA status were confirmed from AWS What's New, but the CLI was not executed.
- **MCP integration:** the supported API/transports were documented from
  Strands docs; no MCP server or tool was started.
- **TypeScript SDK:** official docs confirm it; it was not installed or run in
  this task. Python was chosen for the prototype.
- **Cold start and production cost:** not measurable without deployment. The
  Runtime estimate is arithmetic from published unit prices, not a bill.
- **Account/region for production:** us-west-2 was verified for the spike;
  the owner's final account/region remains an open decision in the spec.

## Why this is the simplest fit

- No new framework is needed: the same Python `Agent` object runs locally and
  inside `BedrockAgentCoreApp`.
- CodeZip avoids a container registry/build for a small dependency set.
- Two read-only local tools keep the prototype deterministic, offline, and
  free of private data. The model cannot browse or call arbitrary services.
- Citations and refusal are enforced from actual tool calls, not only prompt
  wording, matching requirement R6.
- The design leaves a clean path to T-055: replace the synthetic source/capture
  stores, add identity-scoped retrieval and budget guards, then deploy behind
  a feature flag after a disposable-stack review.
