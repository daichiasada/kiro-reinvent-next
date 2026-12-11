# Architecture decision records

Decisions for re:Invent Companion Next. New AWS integrations stay behind feature flags and must
have a documented cost bound and rollback path.

| ADR | Decision | Status | Date |
|---|---|---|---|
| [0001](0001-separate-repository.md) | Build the next architecture in a separate repository | Accepted | 2026-12-10 |
| [0002](0002-data-contract.md) | Treat the existing backup and share formats as the data contract | Accepted | 2026-12-10 |
| [0003](0003-read-only-ai-access.md) | Read-only AI access with per-share tokens | Accepted | 2026-12-10 |
| [0004](0004-amplify-evaluation.md) | Evaluate the new AWS Amplify; hosting-only shell candidate, no backend migration | Accepted (evaluation; no migration) | 2026-12-11 |
| [0005](0005-bedrock-gateway.md) | Do not depend on Amazon Bedrock Gateway or smart routing yet | Accepted (no-go for now) | 2026-12-11 |

Related: [model comparison and selection decision](../model-comparison.md) and the
[re:Invent 2026 announcement map](../reinvent-2026-announcement-map.md).

## ADRs

- [0001: separate repository](0001-separate-repository.md)
- [0002: data contract](0002-data-contract.md)
- [0003: read-only AI access](0003-read-only-ai-access.md)
- [0004: AWS Amplify evaluation](0004-amplify-evaluation.md)
- [0005: Bedrock Gateway](0005-bedrock-gateway.md)
- [0006: AgentCore Navigator](0006-agentcore-navigator.md)
- [0007: AWS Context](0007-aws-context.md)
- [0008: AWS environment](0008-aws-environment.md)
