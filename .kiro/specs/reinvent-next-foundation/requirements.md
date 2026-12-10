# Requirements: re:Invent Companion Next

## 1. Purpose

This spec defines the first release of the new-architecture re:Invent companion app. It must let
the owner capture the conference, review it later, share it safely, and have an AI assistant write
reports from it.

The new app is built in a separate repository so that the current production apps in
`daichiasada/kiro-reinvent` stay safe.

## 2. User stories

### R1 — Preserve existing records

**WHEN** the owner opens the new app with existing backup or share data,
**THE SYSTEM SHALL** read the existing formats without changing them and shall not write to the
existing application's stores.

**Acceptance criteria**

- A backup produced by the current `retranslate` app can be restored into the new app.
- An existing v1 or v2 share link opens and displays the same content as before.
- No migration overwrites or deletes an existing record.
- The owner can run both apps against the same account without data corruption.

### R2 — Capture in the field

**WHEN** the owner attends a session,
**THE SYSTEM SHALL** support live English-to-Japanese captions, Japanese-to-English push-to-talk
conversation, photos with crop and rotation, text and voice memos, and location fixes.

**Acceptance criteria**

- Captions can be started and stopped without leaving a focus view.
- The microphone is never active without a persistent visible listening state.
- Photos keep their original bytes after crop, rotate, or undo.
- The owner can insert a memo between existing entries and delete entries without losing the
  scroll position.

### R3 — Review by time, place, and session

**WHEN** the owner reviews a day,
**THE SYSTEM SHALL** show a timeline grouped by day, with sessions, memos, photos, captions, and
  conversations.

**Acceptance criteria**

- Long-running or resident sessions do not create all-day timeline blocks.
- Captions and photos attach to the best matching session, with a manual override.
- Photos are shown as thumbnails, about five per row on a phone.
- A map shows the owner's own location history for any past day, without a 24-hour limit.
- Conversation and caption summaries are visible; missing summaries are generated only after a
  user action.

### R4 — Share safely

**WHEN** the owner shares an activity with colleagues,
**THE SYSTEM SHALL** create a revocable, read-only snapshot and show its contents before publishing.

**Acceptance criteria**

- The owner sees the actual items and photos that will be shared.
- The default set excludes conversations, precise location trails, hidden items, caption full
  text, and original photos.
- The link is an unguessable UUID and can have a passcode and an expiry.
- The shared page and any AI-facing Markdown include `noindex`, `no-store`, and `no-referrer`.
- An old share link continues to work after the new app is deployed.

### R5 — Let AI read the records

**WHEN** the owner asks an AI assistant to write a report,
**THE SYSTEM SHALL** provide a read-only, authenticated MCP endpoint and an AI-readable Markdown
view of the same snapshot data.

**Acceptance criteria**

- MCP requires a revocable personal access token; tokens are stored only as hashes.
- MCP tools are read-only and cite record IDs and timestamps.
- The Markdown view is generated from exactly the same filtered snapshot as the web view.
- Optional categories (conversations, caption full text) are off by default and require an explicit
  confirmation.

### R6 — Use AWS official knowledge

**WHEN** the owner asks for a next step in a hands-on lab or an answer about AWS,
**THE SYSTEM SHALL** use AWS-official sources with citations, or say that it does not know.

**Acceptance criteria**

- Sources are shown with the answer.
- Secrets and account IDs in captured screen text are masked before sending.
- The owner sees and can edit the exact text that will be sent.
- A missing citation is shown as a warning; it is not silently accepted.

### R7 — Keep cost bounded

**WHEN** a feature calls a paid AWS service,
**THE SYSTEM SHALL** enforce a documented per-day and per-user limit before the call.

**Acceptance criteria**

- The maximum daily cost is estimated in the task record.
- The default model remains the cheapest acceptable one.
- Ergo mode is opt-in and has its own cap and visible waiting state.
- A limit-exceeded response is a normal result, not an outage.

### R8 — Work on phone and PC

**WHEN** the owner uses a phone, a tablet, or a desktop browser,
**THE SYSTEM SHALL** present an appropriate layout without changing the data model.

**Acceptance criteria**

- The desktop layout uses a sidebar and master/detail panes.
- Landscape phones do not enter the desktop layout.
- All controls meet the accessibility target (at least 40px tap targets).
- A PC without microphones or cameras shows an explanation, not a broken screen.

### R9 — Adopt re:Invent 2026 capabilities safely

**WHEN** a re:Invent 2026 announcement fits the product,
**THE SYSTEM SHALL** adopt it through an isolated, reversible integration.

**Acceptance criteria**

- The announcement ID and child issue are recorded.
- The integration is behind a feature flag.
- The architecture change does not affect the current production apps.
- A cost and rollback note is in the task record.

## 3. Open questions

- Which AWS account and region should host the new stack?
- Which new capabilities are mandatory for the first usable release?
- Can the owner's backup prefix be reused read-only, or should the new app have its own bucket?
- What name and public visibility should the new GitHub repository have?