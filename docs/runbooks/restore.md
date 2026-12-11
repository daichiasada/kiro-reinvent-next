# Restore runbook

Use this to prove that a backup can be read in a clean browser profile. This is a test procedure, not
a destructive restore over the owner's current data.

## Steps

1. Create a temporary Cognito user in the target user pool.
2. Sign in on a clean browser profile.
3. Start a backup on a different browser profile that has data, or use a test fixture.
4. In the clean profile, run the restore flow.
5. Verify:
   - memos and text are present;
   - photos and captions are present;
   - conversations and titles are present;
   - captions runs and summaries are present;
   - timeline items and place names are present;
   - photo originals are present where expected;
   - hands-on captures are present;
   - `photoOriginal`, trash, and hidden items restore correctly.
6. Delete the temporary user and all test data.

## Failure handling

- If a row is missing, record the row type and the backup version.
- Do not modify the original backup while investigating.
- File a bugfix spec if the cause is not obvious.