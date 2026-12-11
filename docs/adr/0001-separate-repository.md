# ADR 0001: Build the next architecture in a separate repository

- Status: accepted
- Date: 2026-12-10
- Parent: [daichiasada/kiro-reinvent#17](https://github.com/daichiasada/kiro-reinvent/issues/17)

## Context

The current re:Invent apps are in production and in daily use. re:Invent 2026 announcements suggest
changes that affect the architecture: Amplify for the web/data layer, Strands and AgentCore for
agents, Bedrock Gateway for model access, and AWS Context for knowledge. Applying those changes in
the existing repository would put the conference records and the working app at risk.

## Decision

Build the next architecture in `daichiasada/kiro-reinvent-next` as a spec-driven project. Keep the
existing apps in `daichiasada/kiro-reinvent` as the production source of truth until the owner
approves a cutover.

## Consequences

- New work can use new resources and deployment pipelines without touching production.
- There will be a compatibility layer for existing backups and share links.
- Some code will exist in both repositories during the transition. This is acceptable. The old app
  remains authoritative for production behavior.
- The new repository starts with no automatic deployment to production.

## Rejected alternatives

- **Work in the existing repository behind feature flags.** Rejected for architecture-wide changes:
  CDK changes, IAM changes, and data migrations can still affect the live stack.
- **Big-bang rewrite and switch.** Rejected because the owner needs the current app every day and
  because the old data must remain readable.
