# re:Invent Companion Next

A spec-driven rebuild of the two re:Invent 2026 apps in
[daichiasada/kiro-reinvent](https://github.com/daichiasada/kiro-reinvent):

- **re:Translate** — captions, conversations, photos, memos, timeline, maps, sharing, and AI reports.
- **Session picker** — session recommendations and chat.

The current apps remain in production in `daichiasada/kiro-reinvent`. This repository is the
new-architecture workspace selected in
[Issue #17](https://github.com/daichiasada/kiro-reinvent/issues/17). It starts as a **spec and
steering package**; no application code has been copied or deployed yet.

## Why a separate repository?

Issue #17 asks us to adopt features announced at re:Invent 2026 where they fit. Several candidates
change the architecture rather than one app's code:

- a new front-end and data layer built with the new AWS Amplify experience;
- an agent service built with Amazon Bedrock AgentCore and Strands;
- an evaluation of Amazon Bedrock Gateway and smart routing for model access and cost control;
- cost and observability tooling from the re:Invent announcements.

Those changes should not put the live apps at risk. This repository is the clean room. The live
apps continue to be maintained in `daichiasada/kiro-reinvent` until a feature reaches parity and
the owner approves a cutover.

## Start here

| File | Purpose |
|---|---|
| [.kiro/specs/reinvent-next-foundation/requirements.md](.kiro/specs/reinvent-next-foundation/requirements.md) | User stories and acceptance criteria |
| [.kiro/specs/reinvent-next-foundation/design.md](.kiro/specs/reinvent-next-foundation/design.md) | Target architecture and migration design |
| [.kiro/specs/reinvent-next-foundation/tasks.md](.kiro/specs/reinvent-next-foundation/tasks.md) | Implementation tasks, ordered and trackable |
| [.kiro/steering/product.md](.kiro/steering/product.md) | Product purpose and users |
| [.kiro/steering/tech.md](.kiro/steering/tech.md) | Technology choices and constraints |
| [.kiro/steering/structure.md](.kiro/steering/structure.md) | Repository layout and naming rules |
| [docs/reinvent-2026-announcement-map.md](docs/reinvent-2026-announcement-map.md) | Announcement-to-feature mapping from Issue #17 |

## Non-negotiables

1. **Never lose the owner's data.** The current production data is the source of truth.
2. **Never break the current apps while this repository is being built.**
3. **Read-only first.** Sharing and AI access are read-only until separately approved.
4. **Cost is a feature.** No design may make a worst-case day cost more than about ¥10,000.
5. **Use 2026 re:Invent announcements only where they fit naturally.**

## Status

Specification only. See `tasks.md` for the execution plan and open decisions.