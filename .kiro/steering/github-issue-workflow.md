---
inclusion: always
---

# GitHub Issue workflow

When asked to work on GitHub Issues, use this order.

1. **List all open issues.** Use
   `gh api "repos/{owner}/{repo}/issues?state=open&per_page=100"`.
2. **Work `top priority` first.** If several issues have the `top priority` label, handle them first
   in ascending issue-number order. Then handle the remaining issues in ascending order.
3. **One issue at a time.** Finish or explicitly block the current issue before moving on.
4. **Read the issue body and comments before starting.** Use
   `gh api repos/{owner}/{repo}/issues/{n}` and
   `gh api repos/{owner}/{repo}/issues/{n}/comments`.
5. **Comment and close when done.** Include what changed, what was verified, and commit or PR links.
   Use `gh api -X POST repos/{owner}/{repo}/issues/{n}/comments -f body="..."` and
   `gh api -X PATCH repos/{owner}/{repo}/issues/{n} -f state=closed`.
6. **Keep going until no work remains**, unless a decision, credential, or clarification is needed.
   If new `top priority` issues appear, finish the current one and switch to the priority issue
   before starting another.
7. **Use issue relationships.** Issue #17 in `daichiasada/kiro-reinvent` is the parent of the
   re:Invent 2026 adoption work. Child issues for this repository must link back to it and to the
   announcement entry in `docs/reinvent-2026-announcement-map.md`.

## Long-running commands

Long commands and long agent delegations are often interrupted.

1. Avoid commands that run for many minutes. Target 10–30 minutes per command or delegation.
2. Run long tasks in the background and poll their log or status with short commands. Do not wait
   silently for 30 minutes.
3. Split work by unit: each Playwright spec, each build, each deploy, each commit.
4. Split delegated work by phase: implementation, tests, deploy, commit. Do not put all of them in
   one delegation.
5. Leave a checkpoint after each unit: a commit, a task-status update, or a report file.

## Resuming after an interruption

A message such as "interrupted" does not say how much work was completed. Before continuing:

1. Check `git status`, `git log --oneline -5`, and `git log origin/main..HEAD --oneline`.
2. Check build outputs and deployment state (for example `dist/`, `cdk diff`, CloudFormation).
3. Continue only the remaining work. Do not duplicate a commit or assume an unfinished step is done.
4. Tell the user what was found.

## This repository's git constraints

- Direct commits to `main` are allowed for ordinary application code when the owner has requested
  that workflow.
- `.github/workflows/` changes require a pull request.
- Never force-push to `main`.