# Rollback runbook

## Principle

The new stack is additive. The old app is not a deployment target and must remain usable.

## Roll back the new app

1. Stop sending users to the new app URL.
2. Redeploy the previous web bundle from the last known-good commit.
3. If a Lambda is the cause, redeploy the previous function version or alias.
4. If an API change is the cause, disable the feature flag before changing code.

## Roll back data changes

- Do not delete the old backup or share objects.
- Restore the previous `data.json` version from the versioned bucket if needed.
- If a new optional field breaks an old reader, remove the feature flag and ship a reader fix. Do
  not remove the field from the owner's records.

## Never

- `cdk destroy` the old production stack.
- Delete a bucket or table that contains user data.
- Force-push a fix over a broken release.