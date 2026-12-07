Status: the harness job no longer opens the taste/approved-rules pull request on ai-harness; it still sends the weekly repeated corrections there.
Changed: src/publish/harness.ts keeps only the shared pull request syncer the rejection floor uses; test/harness.test.ts fails if the ai-harness rules pull request comes back.
Next: HARNESS_SYNC_TOKEN can drop pull request write on ai-harness (contents write is enough for the dispatch); that is Krish's permission change.
North Star check (2026-12-07): holds.
