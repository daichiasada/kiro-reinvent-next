# Design: re:Invent Companion Next

## 1. Design goals

1. Prove the new architecture in a separate repository without touching the live apps.
2. Keep the owner's records as the source of truth and make new services rebuildable.
3. Adopt re:Invent 2026 capabilities behind stable interfaces, not through rewrites of every view.
4. Make AI access read-only, scoped, auditable, and cheap by default.

## 2. Current state

```mermaid
flowchart LR
  Phone[Phone browser<br/>IndexedDB] -->|backup| S3B[(S3 backup)]
  Phone -->|share snapshot| S3S[(S3 share)]
  Phone -->|share records| DDB[(DynamoDB share)]
  Phone -->|team positions| Loc[(DynamoDB location)]
  Phone -->|Transcribe / Bedrock| AI1[AWS AI services]
  S3S --> ShareFn[Share Lambda] --> CF[CloudFront /share]
  Phone --> Web[S3 + CloudFront PWA]
```

The current app is local-first. Most records exist only on the phone and in the owner's S3 backup.
The new app must respect this fact; a server-side service cannot magically see everything.

## 3. Target architecture

```mermaid
flowchart TB
  subgraph Client[Web client: Amplify hosting + React]
    UI[Phone / desktop UI]
    Local[(IndexedDB)]
    Sync[Sync + backup adapter]
  end
  subgraph Edge[AWS edge]
    CF[CloudFront]
    Share[Read-only share / llms.txt]---
    end
  subgraph Identity[Amazon Cognito]
    UP[User pool + identity pool]
    end
  subgraph Data[Owner-scoped data]
    S3[(S3: backup, share, exports)]
    DDB[(DynamoDB: shares, tokens, app data)]
    end
  subgraph AI[AI services]
    Policy[Model policy + budget gate]
    Bedrock[Amazon Bedrock<br/>Nova / Ergo / Haiku]
    KB[Knowledge Bases + AWS-approved sources]
    Agent[Strands on AgentCore Runtime]
    end
  UI --> Local --> Sync --> S3
  UI --> UP
  Sync --> DDB
  UI --> Policy --> Bedrock
  Policy --> Agent --> KB
  CF --> Share
  Share --> S3
  Share --> DDB
```

## 4. Key design decisions

### 4.1 Additive data contract

The existing backup JSON is the interop contract. New fields are optional and versioned. Old
readers ignore new fields. The new app has its own stores but can import and display the old
format.

### 4.2 One model-policy module

`services/shared/model-policy.ts` owns:

- model IDs and per-task defaults;
- timeout, token, and per-user daily limits;
- fallback order;
- cost estimation;
- feature flags.

Views never call Bedrock directly.

### 4.3 Read-only sharing and AI access

- Snapshot publishing remains a copy, not a live view.
- The web viewer, AI Markdown, `llms.txt`, and MCP all derive from one snapshot builder.
- The MCP endpoint accepts a personal access token and derives the identity ID only from a
  server-side token table row.
- The MCP tools are read-only. Writes require a separate spec.

### 4.4 Agent architecture

Agent workflows run in a separate service under `services/agents/`:

- Strands defines the agent loop and tool permissions.
- AgentCore Runtime is the first candidate for managed execution.
- Tools are exposed through an MCP-compatible interface.
- The first agent is the hands-on Navigator: it uses official AWS knowledge sources and returns
  citations. It must not invent a next step when no source is available.

### 4.5 Amplify migration

Amplify is used for the new app's shell, auth integration, and hosting. The migration is staged:
the existing app remains the source of truth until an import path proves parity. No existing
Cognito client, callback, or identity pool is modified.

### 4.6 Deploy safety

- New stack name: `ReInventCompanion`.
- No shared resource with the current production app is replaced.
- New infrastructure is validated in a disposable stack before the first production deploy.
- The live `kiro-reinvent` app keeps deploying from its own repository.

## 5. Sequence: publishing a read-only activity page

```mermaid
sequenceDiagram
  participant U as Owner browser
  participant S as Snapshot builder
  participant DDB as Share table
  participant S3 as Share bucket
  participant V as Viewer / AI
  U->>S: choose categories and items
  S->>S: filter private fields, render JSON + Markdown
  S->>S3: put share/<id>.json and share/<id>.md
  S->>DDB: put share record with expiry
  S-->>U: URL and optional index URL
  V->>ShareFn: GET /share-api/<id>/md
  ShareFn->>DDB: verify record and expiry/revocation
  ShareFn->>S3: read Markdown
  ShareFn-->>V: text/markdown, no-store, noindex
```

## 6. Cost and failure handling

- Every model call has a timeout, a token cap, and a fallback answer.
- Every public endpoint has a per-IP rate limit and a daily cap.
- When a limit is reached, the UI shows the normal result plus a clear Japanese message.
- An AI answer without a source is shown with a warning, not as fact.
- A failed write never replaces the original record.

## 7. Testing strategy

| Layer | Test |
|---|---|
| Pure functions | `scripts/*-check.mjs`, run in `npm run build` |
| Data compatibility | Fixtures for old backups, old share links, old HTML exports |
| UI | Playwright at 360, 412, 1280, 1920 widths |
| API | Disposable test stack with signed requests |
| Deployment | `cdk diff` reviewed, then production smoke tests |
| Privacy | One user cannot read another's data; private fields never appear in share payloads |

## 8. Rollout

1. Build and test this repository alone.
2. Import a copy of the owner's backup into the new app.
3. Use the new app in parallel for a day.
4. Keep the old app as the primary tool until the owner approves the switch.
5. Do not remove or disable the old app.