# Deploy runbook

## Preconditions

- AWS credentials for the new stack's account are configured.
- `cdk diff` has been reviewed. It contains only intended additive changes.
- `npm run build` and the relevant unit checks pass.
- The current production apps are not referenced by the deploy command.

## Steps

```bash
cd infra
npx cdk diff
npx cdk deploy --require-approval never --outputs-file outputs.json
```

## Post-deploy

1. Open the new app URL and sign in with a temporary test user.
2. Check the health route and one read-only data path.
3. Run the Playwright smoke spec against the deployed URL.
4. Delete the temporary user and test data.
5. Record the result in `qa/reports/` and in the task.

## Stop conditions

- A resource replacement or deletion is shown in the diff.
- The stack depends on a resource in the old production stack without an explicit decision.
- The owner's live data would be modified.
