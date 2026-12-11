# ADR 0007: AWS Context as a knowledge source for ask and Navigator

- Status: proposed for a small spike; not adopted
- Date: 2026-12-10
- Related: Issue #5 in `daichiasada/kiro-reinvent-next`, parent `daichiasada/kiro-reinvent#17`

## What was confirmed

- AWS Context is a managed service that connects existing data and documents and builds a
  governed "context graph" for agents. Agents query it through APIs or MCP tools. Supported
  sources include S3, DynamoDB, Glue Data Catalog, Redshift, Aurora, RDS, SharePoint, Google Drive,
  Confluence, Salesforce and others.
- It is generally available in **US East (N. Virginia), US West (Oregon), and Europe (Ireland)**.
  us-west-2 is supported.
  [What's New](https://aws.amazon.com/about-aws/whats-new/2026/12/aws-context-is-now-generally-available/)
- The MCP endpoint is `https://context-mcp.<region>.api.aws/mcp` and uses MCP Streamable HTTP.
  A client supplies an `agentContextId` for each call.
  [AWS Context MCP server](https://docs.aws.amazon.com/context/latest/userguide/mcp-server.html)
- Pricing (public pricing page, checked 2026-12-10):
  - Context graph agentic operations: **US$0.04 per agent unit**.
  - In-memory graph storage: **US$5 per GB-month**, except storage for graphs built from supported
    AWS structured data services, which is free.
  - The page gives a trial example of 3,750 agent units for one operation class; actual unit
    consumption depends on the operation and response mode.
  [AWS Context pricing](https://aws.amazon.com/data/context/pricing/)

## Fit with the product

The ask feature currently uses AWS Knowledge MCP and a Bedrock Knowledge Base, with deterministic
citation rules: an answer without a cited source is not shown. AWS Context is a plausible additional
source because it also exposes MCP tools and records provenance. It is **not** a drop-in replacement
for official AWS documentation:

- Our ask answers must cite official AWS documentation. A context graph built from our own DynamoDB,
  S3, or business documents is a different corpus and must not be presented as AWS documentation.
- A graph built from the app's own records could duplicate the existing read-only MCP/backup path.
  It must respect hidden/trash/share rules and must not make private records available to a wider
  agent audience.
- The MCP endpoint is a shared regional endpoint and requires an `agentContextId`. We need to
  verify authentication, resource scoping, and whether a browser-hosted agent can call it safely.
  The likely first integration is in the backend agent service, not in the browser.

## Cost check

The new-service cost has two parts:

1. Graph storage: free for supported AWS structured sources, so a small DynamoDB/S3 metadata graph
   may be inexpensive. The actual graph size and whether our source type qualifies must be measured.
2. Agentic operations: $0.04 per agent unit. The page's trial examples imply that a retrieval call
   can consume a fraction of an agent unit, but **the exact units per call for our workload are
   unknown**. As a conservative ceiling, 1,000 calls/day at 1 unit each would be $40/day
   (about ¥6,000) and 2,500 calls/day at 1 unit each would be $100/day (about ¥15,000), which would
   exceed the owner's ¥10,000/day rule. Therefore a hard daily cap is required before any use.

We will not create a graph until the daily cap and unit consumption are measured in a disposable
experiment. No background ingestion loop will be enabled by default.

## Decision

**Do not adopt AWS Context in the production ask path now.** It is GA and us-west-2 is supported,
but the corpus fit is unclear for a documentation-grounded Q&A feature, and the per-operation unit
cost is not yet measured for our workload.

Run a small, time-boxed spike only if the owner wants the extra knowledge source:

1. Create one disposable context graph in us-west-2 from a tiny, non-sensitive synthetic dataset.
2. Call its MCP endpoint from the Strands prototype in `services/agents/navigator/`.
3. Measure agent units and latency for 10 fixed queries.
4. Delete the graph and any related resources.
5. Only then decide whether it belongs beside (not instead of) AWS Knowledge MCP and the Bedrock
   Knowledge Base, and define a daily request cap.

## Consequences

- No AWS Context resource is created by this decision.
- The existing ask design remains unchanged and continues to cite official AWS documentation.
- The next related task is T-055 (hands-on Navigator), which should reuse the same citation policy
  if a context graph is ever added.
