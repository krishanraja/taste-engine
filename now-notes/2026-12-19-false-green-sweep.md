# False green sweep of the scheduled jobs (2026-12-19)

Status: taste-weekly had not finished since 28 Nov: Control Center's clock dispatched it on 5, 12 and 19 Dec and each run was cancelled at the job's 15-minute limit (its run time had grown from 2 to 14 minutes with the whys it reads), so no claims, proposals or week score were written and its model calls were never metered. The limit is now 60 minutes and distil logs one counts-only line per venture. taste-harness's log now shows its repeat counts and reading marker (they were dropped by src/log.ts, so a green run proved nothing; ai-harness did receive each day's dispatch). taste-daily writes when there is input. taste-rejections reports ok every day, but the floor pull request it keeps updating, content-engine #1124 (open since 8 Dec), fails content-engine's check:floor-groups with 201 standards in no group in config/floor-groups.json, so the floor has not reached content-engine since the merge of #1121 on 7 Dec. Branch claude/false-green-sweep, not pushed.

Next: in content-engine, find why the job that groups the week's new floor standards into config/floor-groups.json (last commit 5 Dec) stopped, so #1124 can pass check:floor-groups and merge; then confirm the 26 Dec weekly run ends with a `"job":"taste_weekly","status":"ok"` line.

North Star check (2026-12-19): holds.
