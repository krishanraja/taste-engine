# History log

Newest first. Lines moved here from `NOW.md` keep their words verbatim; nothing in this file describes current
behaviour. `NOW.md` does. Status before 23 Nov 2026: [`now-log-to-2026-11-23.md`](now-log-to-2026-11-23.md).

## 2026-12-21

`NOW.md` was reconciled at `1104d2b`: it held 16 status lines (the limit is 8), one of them twice, still called the
repository `inspirationhouse`, and named a branch, a pull request and two asks of Krish that were already closed.

### Moved from "Where it is right now", verbatim

- taste-weekly had not finished since 28 Nov: Control Center's clock dispatched it on 5, 12 and 19 Dec and each run was cancelled at the job's 15-minute limit (its run time had grown from 2 to 14 minutes with the whys it reads), so no claims, proposals or week score were written and its model calls were never metered. The limit is now 60 minutes and distil logs one counts-only line per venture. taste-harness's log now shows its repeat counts and reading marker (they were dropped by src/log.ts, so a green run proved nothing; ai-harness did receive each day's dispatch). taste-daily writes when there is input. taste-rejections reports ok every day, but the floor pull request it keeps updating, content-engine #1124 (open since 8 Dec), fails content-engine's check:floor-groups with 201 standards in no group in config/floor-groups.json, so the floor has not reached content-engine since the merge of #1121 on 7 Dec. Branch claude/false-green-sweep, not pushed. (2026-12-19)
- the harness job links each repeated correction to the floor standards its evidence produced (else its craft layer, else none; approved or reworded standards only), upserts one row per repeat into content-engine's taste_repeat_checks, and classes what the repeat gate did before each repeat from repeat_gate_runs (caught, flagged_shipped, passed_then_corrected, no_check), as counts only. (2026-12-07)
- the harness job no longer opens the taste/approved-rules pull request on ai-harness; it still sends the weekly repeated corrections there. (2026-12-07)
- Recorded Krish's ruling that an excerpt he speaks on the voice orb and confirms by tap counts as his words; the collector already files such reports as krish_words, so only the docs and a code comment changed. (2026-12-05)
- The ledger now accepts the source engine_amend (content-engine's taste_evidence_source_check lists it, applied live 2026-12-02), so the daily run files Krish's rewording of a growth engine's draft as krish_action evidence with no flag to turn on (Ruling, Krish, 2026-12-02). docs/HOW_IT_WORKS.md says so. (2026-12-02)
- a new collect group reads Krish's amended growth engine words from Control Center's growth_engine_proposals. A change to wording or design is krish_action evidence (source engine_amend) in the engine's own venture; targeting changes, targeting No reasons and typed problems go to engine_incidents for the internal auditor. The evidence half is built and off until content-engine's taste_evidence_source_check lists engine_amend; a live dry run was not checked here (no database credentials in this environment). (2026-12-01)
- a new collect group reads Krish's amended growth engine words from Control Center's growth_engine_proposals. A change to wording or design is krish_action evidence (source engine_amend) in the engine's own venture; targeting changes, targeting No reasons and typed problems go to engine_incidents for the internal auditor. The evidence half is built and off until content-engine's taste_evidence_source_check lists engine_amend; a live dry run was not checked here (no database credentials in this environment). (2026-12-01)
- the North Star is set, with its number and a ladder pending its first reading (Krish asked Claude to set it on 2026-11-29). (2026-11-29)
- the North Star now names what it serves above it (the Serves line Krish approved on 2026-11-29), so the auditor's vision check can trace its number to the Ikigai or the priority ladder. (2026-11-29)
- Rendered headers, the backstop and the package now name krishanraja/taste-engine (the meter key and repeats refs keep inspirationhouse, which content-engine and ai-harness read). The README maps every reader and writer in the fleet. The weekly run records proposals_open, proposals_oldest_open_days and days_since_last_decision. The workflow signal carve-out from rule 11 is written down and tested. A new collector reads the spoken rules Krish kept or reworded as Make Your Mind Up voice evidence, waiting on content-engine's source list. (2026-11-29)
- Documentation checked against the code. The README now opens as taste-engine, says its place in the second brain and names its former name; the README and HOW_IT_WORKS.md list the `taste_retro` run beside the other five; the spoken rules collector is written down as built and off until Krish approves content-engine's source migration; decorative divider comments are gone from two source files. Every relative link resolves; every backticked path resolves in this repository or the sibling repository it names. (2026-11-29)
- Only taste enters the ledger. Every report a session sends through `report_to_taste_engine` is sorted by fixed rules (`src/collect/reportSort.ts`): one about how a session, engine or pipeline behaved, or a session's own notes, never becomes taste, and his words go to content-engine's `engine_incidents`, where the internal auditor reads them; one that names a problem and a judgement stays taste and is filed for the auditor too. Reports filed earlier are sorted the same way on the next daily run. A live dry run on 2026-11-26 read 677 reports: 19 leave taste (18 filed earlier), 64 stay as mixed. (2026-11-26)
- The README says in one page how to post and how to read; `docs/TWO_WAY.md` is the posting contract with examples; the full stage detail is `docs/HOW_IT_WORKS.md`; design records and the old status log are in `docs/history/`. (2026-11-26)
- Defects leave the Rejections floor: on 2026-11-23 its run moved 109 records to content-engine's `engine_incidents` and logged 14 mixed ones there while keeping them as taste (Ruling, Krish, 2026-11-23: the taste system holds only preference and inspiration).
- The daily, weekly, harness, cards and rejections jobs run on GitHub Actions, dispatched by Control Center's clock; their own cron schedules stay off while `TASTE_ENABLED` is unset. The last daily run (2026-11-25 05:17 UTC) succeeded.
- Every reader of taste evidence skips rows marked reference material and withdrawn rows; the tagger reads each card's own words first and picks only from content-engine's style ids.

### Moved from "What changed recently", verbatim

- 2026-12-07 src/publish/repeatStandards.ts (new), src/publish/repeats.ts, src/cli.ts, test/repeatStandards.test.ts (new), test/repeats.test.ts, test/harness.test.ts, docs/HOW_IT_WORKS.md, README.md.
- 2026-12-07 src/publish/harness.ts keeps only the shared pull request syncer the rejection floor uses; test/harness.test.ts fails if the ai-harness rules pull request comes back.
- 2026-11-29 src/publish/harness.ts, src/rejection/render.ts, src/rejection/publish.ts, src/collect/gitTaste.ts, scripts/taste_backstop.py, package.json, AGENTS.md title, README.md, src/publish/propose.ts, src/cli.ts, src/log.ts, src/signal/vocab.ts, docs/HOW_IT_WORKS.md, src/collect/spokenRules.ts, src/evidence.ts, src/venture.ts, tests.
- 2026-11-29 README.md, docs/HOW_IT_WORKS.md, src/collect/feedbackCues.ts, src/retro/retro.ts.
- 2026-11-26 Krish asked that the ledger hold only taste and that anything else go to the internal auditor; session reports are now sorted on arrival and the docs were cut to what a reader needs.
- 2026-11-23 Krish ruled that the taste system holds only preference and inspiration.
- 2026-11-14 This `NOW.md` written in the steward's schema; closeout notes fold into it on main.

### Moved from "What is next and what is waiting on Krish", verbatim

- Next (2026-12-19): in content-engine, find why the job that groups the week's new floor standards into config/floor-groups.json (last commit 5 Dec) stopped, so #1124 can pass check:floor-groups and merge; then confirm the 26 Dec weekly run ends with a `"job":"taste_weekly","status":"ok"` line.
- Read the next failed `taste_weekly` run's `counts.distil_failures`; if it says `max_tokens`, split that venture's whys into two calls.
- When a workflow passes `SUPABASE_PROJECT_REF` from a repository variable, drop the default in `src/config.ts` and the test's allowance.
- Waiting on Krish: a North Star for this repository; `TASTE_REJECTIONS_CLOCK=on` for the rejections floor's daily run.
- North Star check (2026-12-19): holds.
