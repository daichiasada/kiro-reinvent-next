# ADR 0008: Use the existing AWS account and identity pools

- Status: accepted (owner decision, 2026-12-10)
- Parent: `daichiasada/kiro-reinvent#17`

## Decision

The new app is deployed in the same AWS account and region as the current apps (`us-west-2`).

- The existing Cognito user pool is the sign-in source. The owner keeps the same account.
- The existing Cognito identity pool is reused so the signed-in user gets the same identity ID.
- Existing backups are read from the existing backup bucket, but the new app must not overwrite or
  delete them.
- New tables, buckets, functions, and the `ReInventCompanion` stack use new names and are additive.
- The old `ReInventTranslator`, `ReInventPicker`, `ReInventCostAlerts`, and
  `ReInventObservability` stacks are not modified by the new app.

Account IDs, user pool IDs, identity pool IDs, bucket names, and table names are environment
values. They belong in CDK context, stack outputs, or deployment configuration, not in source
code.

## Consequences

- Existing users can sign in without a new password.
- The new app can be tested against a copy of real backup data without migrating it.
- A deployment mistake could still affect the same account. Therefore the new stack must pass the
  disposable test stack first, and `cdk diff` must be reviewed for every deploy.
- The new app must not become a second writer to the old app's stores until the owner approves a
  cutover plan.
