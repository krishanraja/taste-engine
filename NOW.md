---
repo: krishanraja/taste-engine
product: taste-engine (the taste ledger)
as_of: 2026-12-31
head: 6be5686
lifecycle: live
production_url: none
state_doc: NOW.md
history_log: docs/history/LOG.md
truth_files: [docs/NORTH_STAR.md, README.md, AGENTS.md]
authority_order: [docs/NORTH_STAR.md, AGENTS.md, README.md]
steward: https://github.com/krishanraja/ai-harness/blob/main/docs/steward/RUNBOOK.md
---

# taste-engine: where it is right now

## What it is

The taste ledger (called Inspiration House, `inspirationhouse`, until its rename). It turns what Krish saves and judges into a record of why he likes it, asks him to confirm the patterns, and gives the confirmed rules to the systems that write and produce for him (content-engine while drafting, and every session through Control Center's `get_approved_taste`). Headless: it runs on GitHub Actions and keeps its state in the Mindmaker OS database. `README.md` has how to post and read; `AGENTS.md` has the rules.

## Who it is for and why it matters for Mindmake

Krish, and every writer and maker in the fleet: output gets closer to his taste each week only through rules he approved, keyed by venture. An unanswered proposal helps nobody, so the lever here is his decision.

## Where it is right now (as of 2026-12-31)

<!-- north-star-state {"week_of":"2026-12-21","week_target":null,"current":50,"current_as_of":"2026-12-21","current_source":"content-engine mindmake_studio_learning_proposals, status approved or corrected, decided_by Krish, venture publication, cumulative (read-only query, 2026-12-21)","urgency":5,"urgency_reason":"no movement for 27 days (last decision 2026-11-24); the count of 50 is 48 rejection floor groups and 2 taste rules"} --> **North Star number: U5, stalled.** Taste rules Krish has approved that the makers read: 50 by the source as written, against 40 by 22 February 2027, but 48 of those are groups of rejection standards and 2 are taste rules. Two older rules filed without a venture bring what `get_approved_taste` serves to 4. Krish last decided one on 24 November 2026, five days before the target was set. The next decision is the only thing that moves it.

- The nightly run of 31 December 2026 (GitHub run 52907373896) was the first under `judge-v3`. No reading failed, against 24 the day before, after the answer limit was raised. It filed 166 judgements (12 anchored, 73 partial, 32 unanchored, 49 set aside), put 28 instructions in force and held 10 that make no sense alone. Read by hand, four of the 28 are jobs to do once, read as lasting. The prompt now says a job is one-off, and that a sentence saying what something should and should not be is an instruction (`judge-v4`). The new revision reads the rows already judged once more, at about the cost of one night, so 1,079 rows still wait. (2026-12-31)
- Krish asked for the judge's first real run on 30 December 2026 (GitHub run 52856423487). It filed 142 judgements (12 anchored, 65 partial, 21 unanchored, 44 set aside) and put 29 instructions in force. 24 of the 150 rows it asked the model about failed, so the run is recorded as failed. The answer limit was 2000 tokens and the model's own thinking counts toward it. It is now 16000, and a run records why each row failed, by class only. Krish then ruled that an instruction that makes no sense alone is held. The judge now answers that question for each instruction (`judge-v3`), and code puts one in force only on a plain yes, so what was already judged is read once more, newest first, at about the cost of the first run. The first run cost $1.74 for the judge. (2026-12-30)
- The judge (the daily stage that files what each thing Krish typed was about) now reads context that a recovery job adds later to a session report's `meta`. A subject matched to the archived conversation he said it in (`meta.about` with `origin: "transcript"`) is filed with the origin `transcript` and grades as anchored. Where the conversation cannot be read back, the judge shows the model the title of the session he said it in (`meta.session_title`) and the titles of up to three pieces of work that session made around then (`meta.session_work`), each on its own line, cut to length and with secret-shaped text masked. Code never files either as the subject. A subject the model names from them is kept only when every word of it that carries meaning is found in his words or in that context, it is filed as the model's guess, and the row grades as partial. The prompt changed, so the judge's revision is now `judge-v2`. Checked on invented rows only, in the unit tests and against a local database with content-engine's migrations. It has not run on live data, and no judgement has been written to the live database yet, so the new revision costs no extra reading. One gap is left as it was: content-engine's view `taste_in_force` shows a judgement's subject label without saying where the label came from, so a maker reading a lasting instruction cannot tell a subject the model guessed from one a session sent, and closing that needs a change to the view in content-engine. (2026-12-30)
- When Krish takes an answer back or changes it, a collector withdraws that piece of evidence. The judge stage now starts by clearing the judgements made from withdrawn evidence, in the same daily run, so the judgements table no longer holds his phrases from it. A judgement he never struck is deleted, and it is made again if the evidence stands again. A judgement he struck is never deleted: it is emptied and keeps only the strike, so an instruction he struck cannot come back into force. Checked on invented rows against a local database with content-engine's real migrations. It has not run on live data. (2026-12-30)
- The engine now files what each thing Krish typed was about, what he liked or disliked and why (a new daily stage, the judge), and only words that say what they were about count toward a why, a signal, a claim or a floor standard. A lasting instruction he types is written in force the same day in his exact words. The weekly run fills one sitting of at most 12 questions, carries the questions already waiting into it without filing them again, and never asks what is open or was decided. A command builds an exam from his past decisions. The North Star number is now the share of published pieces he accepts first time (Ruling, Krish, 2026-12-30), and the daily run reads it. None of this has run on live data: the judge writes nothing until content-engine's migration 20270102090000_taste_judgements.sql is applied, and it counts judgements_table_missing until then. (2026-12-30)
- The two lines in the North Star file that say which of Krish's goals this project helps, and what the project is for, are now plain sentences that make sense to someone who has never seen it. The North Star, its number, target and date are unchanged. (2026-12-25)
- The North Star file now names the goal of Krish's that this repository serves, and says in one line what the repository is there to do. Its North Star, number, target and date are unchanged. (2026-12-25)
- `docs/QUALITY_MANUAL.md` says what good means for each live part, how it is checked and how to raise it, and every pull request checks that the paths and checks it names are real. A model prompt can no longer change under its old revision without failing the pull request, and the weekly run records the distiller's revision. The daily run now counts how the tagger's guesses compare with Krish's answers and whether its last 20 all named one route; the first reading comes from the next daily run after this merges. (2026-12-24)
- The daily run now reads this engine's North Star itself. The recorded run of 22 December printed 50 approved: 2 taste rules and 48 rejection floor decisions, with 2 more taste rules that carry no venture. A run that GitHub cuts off is recorded as failed with its model cost counted; none has been cut off since that was added. What moves the number is still Krish's answers to the open taste rules. (2026-12-22)
- **15 taste rules are waiting for Krish's yes, no or reword:** 7 for Make Your Mind Up, 5 for Heartside, 3 for Mindmake. (2026-12-22)
- Every venture except Make Your Mind Up has no approved taste rule, so `get_approved_taste` returns nothing for it and its makers work without his taste. (2026-12-21)
- **Running:** the daily, harness and rejections jobs succeeded on 21 December. The rejection floor reaches content-engine again: its pull requests #1124 and #1179 merged on 20 and 21 December. (2026-12-21)
- **Not proven:** the weekly job, the one that writes proposals, has not recorded a finished run since 28 November. The runs of 5, 12 and 19 December were cancelled at the old 15-minute limit; the 19 December run wrote three proposals before it was cut off. The limit is now 60 minutes (#82, merged 19 December) and the first run under it is due on 26 December. (2026-12-21)
- **Built and off:** the collector for spoken rules Krish kept or reworded. content-engine's `taste_evidence_source_check` does not list `spoken_rules`. (2026-12-21)

## What changed recently

- 2026-12-30 2026-12-30 `src/judge/judge.ts` has `clearWithdrawn`, and the daily run counts `judge_withdrawn` and `judge_strikes_kept`. `docs/HOW_IT_WORKS.md` says so.
- 2026-12-30 2026-12-30 `src/judge/` and `src/exam/` are new. `src/publish/propose.ts` files the weekly sitting and the three-a-week cap is gone. `src/score/northStar.ts` reads the new number and still reports the old counts. The rejections job drafts again only the groups of makers whose records changed. A picture card with none of his words keeps its tags and no guessed answers. `docs/HOW_IT_WORKS.md`, `docs/QUALITY_MANUAL.md`, `docs/TWO_WAY.md` and `README.md` say so.
- 2026-12-24 `test/prompt-revisions.test.ts` and `src/score/tagger.ts` are new. `docs/HOW_IT_WORKS.md` names `.github/workflows/ci.yml` as the owner of the migration list, and says content-engine now holds the migration for `spoken_rules` (`20270101090700`), applied by hand; whether it is live was not checked.
- 2026-12-22 This page is public, so it no longer repeats the size of the rejection floor's queue, filing dates from the shared database, or a job that belongs to another repository.
- 2026-12-22 The count of approved rules with no venture takes only this ledger's own, so a studio suggestion filed in the same class can never be counted as a rule the makers read.
- 2026-12-22 Content-engine is read with the run's own token, so a refused anonymous read no longer holds the floor. The weekly run spends no question on a paused venture. Five more jobs take the clock's name, so a scheduled run can be recorded as one once Control Center passes `clock`. The closeout fold reads the hook's hash from the harness workflow. The critical `vite` advisory (tests only) is gone.
- 2026-12-21 The number was read for the first time, and `NOW.md` was reconciled with the database, the runs and the merged pull requests. Older lines moved verbatim to `docs/history/LOG.md`.
- 2026-12-19 The weekly job's limit went from 15 to 60 minutes, and the harness log shows its repeat counts again (#82).
- 2026-12-07 Repeated corrections link to the floor standards they produced; this engine stopped proposing approved rules to ai-harness by pull request.

## What is next and what is waiting on Krish

- Next (2026-12-31): after the next `taste_daily` run, read every instruction in force by hand and check that no one-time job is among them.
- Then Krish answers the 3 Mindmake rules, which gives its makers their first approved taste. The 5 Heartside rules stay open while Heartside is paused (Krish, 2026-12-20); they come back when Krish lifts the pause.
- Any session, on or after 26 December: confirm the weekly run ends with `"job":"taste_weekly","status":"ok"`. If it fails, read that run's `counts.distil_failures`; if it says `max_tokens`, split that venture's whys into two calls.
- Waiting on Krish: whether the number counts only taste rules (4 today) or keeps counting floor groups with a higher target. Not yet filed on Krish's actions ledger.
- Waiting on Krish: approval of the content-engine migration that lets `spoken_rules` into the ledger. Not yet filed on Krish's actions ledger.
- Any session, when a workflow passes `SUPABASE_PROJECT_REF` from a repository variable: drop the default in `src/config.ts` and the test's allowance.
- North Star check (2026-12-31): holds.

## Read next

1. `docs/NORTH_STAR.md`: the outcome, the number and what counts.
2. `README.md`: how to post to the ledger and read from it.
3. `AGENTS.md`: the rules every change keeps.
4. `docs/HOW_IT_WORKS.md`: every stage, for the one you are changing; `docs/TWO_WAY.md`: the posting contract.

## Do not trust

- The generated `north-star` block in `AGENTS.md` where it says the North Star is not set and the urgency is U4 until Krish sets a number. `docs/NORTH_STAR.md` was set on 29 November 2026. ai-harness publishes that block, so the fix belongs there.
- The North Star reading dated 21 December as a machine reading: it was taken by hand. The daily run of 22 December printed the same four counts, and Control Center has no reader for the number yet.
- Everything in `docs/history/`.
