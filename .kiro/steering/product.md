---
inclusion: always
---

# Product overview

## One sentence

**re:Invent Companion Next** helps a Japanese-speaking engineer capture what happened at AWS
re:Invent — keynotes, sessions, conversations, photos, places — and turn it into useful notes,
reports, and recommendations for themselves and their colleagues.

## Primary user

The owner is **daichiasada**, a Japanese-speaking AWS engineer attending re:Invent in Las Vegas.
He uses a phone all day and a PC for review and reporting. He is often in poor networks, in a
 hurry, and holding the phone toward a stage.

He has already said which failures matter most:

1. Losing his records is the worst outcome.
2. Breaking the working app during the conference is next.
3. Extra taps and cluttered screens are real problems, not cosmetic ones.

## Secondary users

- Colleagues who receive read-only activity links, AI-friendly Markdown, or an `llms.txt` index.
- The owner's future self, using an AI assistant (Kiro, Claude, or another MCP client) to write
  trip reports from the stored records.

## Product principles

- **Local first.** Recording must work when the network is bad. Data is durable on the device and
  backed up to the owner's own AWS account.
- **Additive, not destructive.** New features must not change existing records in surprising ways.
  Photos keep originals. Deletes are recoverable where possible.
- **Read-only by default.** Any sharing or AI access is read-only unless the owner separately
  approves a write operation.
- **Evidence over hallucination.** AI answers about AWS must cite official sources. Generated
  summaries must be traceable to the underlying records.
- **One thumb.** The most important actions are large, separated, and usable with one hand.
- **Quiet by default.** No noisy toasts, badges, or always-on microphones without a clear,
  persistent state indicator.

## Success criteria

A feature is done only when:

- It works on the phone layout and the desktop layout.
- It does not change existing data without an explicit user action.
- Its cost is bounded and documented.
- Its tests run against the deployed app where feasible.
- The result can be explained in a short issue comment.

## Out of scope for now

- Multi-tenant SaaS features.
- Public social sharing.
- Automatic deletion of user content by AI.
- Replacing the current production apps before feature parity is demonstrated.