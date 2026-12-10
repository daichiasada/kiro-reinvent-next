---
inclusion: always
---

# Repository structure and conventions

## Intended layout

```text
.
├── README.md
├── .gitignore
├── .kiro/
│   ├── specs/
│   │   └── reinvent-next-foundation/
│   │       ├── requirements.md
│   │       ├── design.md
│   │       └── tasks.md
│   └── steering/
│       ├── product.md
│       ├── tech.md
│       ├── structure.md
│       ├── github-issue-workflow.md
│       ├── reinvent-2026-features.md
│       ├── aws-cost-and-safety.md
│       └── qa-and-data-safety.md
├── docs/
│   ├── reinvent-2026-announcement-map.md
│   ├── adr/                         # Architecture decision records
│   └── runbooks/                    # Deploy, rollback, restore, incident notes
├── apps/
│   ├── web/                         # React PWA (created by task T-021)
│   └── mcp/                         # Read-only MCP package or endpoint (created later)
├── services/
│   ├── agents/                      # Strands/AgentCore agent definitions
│   └── shared/                      # Shared TypeScript types and utilities
├── infra/                           # AWS CDK application and stacks
│   ├── bin/
│   ├── lib/
│   ├── lambda/                      # Lambda source, grouped by function
│   ├── scripts/                     # Benchmarks and operations scripts
│   └── test/                        # Disposable test-stack harness
└── qa/
    ├── tests/                       # Playwright specs
    ├── fixtures/                    # Seed data and legacy formats
    └── reports/                     # QA reports and screenshots (no secrets)
```

## Naming

- TypeScript files use `kebab-case.ts` for modules and `PascalCase.tsx` for React components.
- CDK stack names are prefixed with `ReInventCompanion`.
- Lambda function folders use the function purpose, for example `lambda/share/`.
- Tests use `<project>.<feature>.spec.ts`; user story IDs use `US<number>` and must not be reused.

## Data ownership

Every persistent user-owned object must be keyed or prefixed by the caller's identity. IAM policies
must express the same rule with `dynamodb:LeadingKeys` or an S3 prefix. Never rely on a client-sent
owner id.

## Backward compatibility

Any data format change must include:

1. An additive field or a new version number.
2. A reader that accepts both the old and new format.
3. A test fixture of the old format.

## Branch and commit style

- Branch naming: `feat/<topic>`, `fix/<topic>`, or `docs/<topic>`.
- Commits describe the user-visible change and reference the task ID, for example
  `feat: read-only reference mode (T-031)`.
- Commits are made as `Kiro Agent <244629292+kiro-agent@users.noreply.github.com>`.
- Do not force-push to `main`.