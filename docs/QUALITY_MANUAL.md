# Quality manual

**What this repository makes.** A ledger of Krish's taste: his words, the reasons read from them, the rules he approves and the floor of what he rejects. Every maker in the fleet reads the last two.

**What 11 out of 10 means.** Freeze 100 cards and drafts he has already judged, with his verdicts hidden. A new version of the tagger or the distiller must call at least 80 right and give his stated reason on at least 60 before it ships. Then he sees 20 pairs from one maker, one of each pair made with his approved rules, and the ruled one must win 14. A rule he rewords, or a pair the rules lose, joins the frozen set. These numbers are proposals; Krish has set none of them.

**Where it stands, 24 December 2026.** That set does not exist, so nobody knows how often a tag or a claim is right. The number says 50 approved against a target of 40 by 22 February 2027, and 48 of those are groups of rejection standards ([NOW.md](../NOW.md)). The makers read 4 taste rules. Krish last decided one on 24 November, and the weekly job that drafts them has not finished a run since 28 November.

## How to use this

1. Pick one part and read its entry, then its stage in [How it works](HOW_IT_WORKS.md), which owns the detail.
2. Follow [The loop](#the-loop). Change one thing.
3. Prove it with the named check. Where the check misses the bar, use the named judge.
4. Write the reading back into **Last result** with its date. If something got through, add a row to the misses table.

This page is public. Add nothing Krish typed, no wording of a rule and no size of a private queue unless this repository already publishes it. "Read live" means the fact is only in the shared database.

## The parts

### Approved taste rules

- **Bar.** Krish approved or reworded it, a maker can apply it tomorrow, and `get_approved_taste` serves it to its own venture only. 40 by 22 February 2027 ([North Star](NORTH_STAR.md), 29 November).
- **Good.** The two Make Your Mind Up taste rules he approved. Read live: the view `taste_profile_form`.
- **Bad.** 21 December, the first reading of the number: 48 of the 50 were groups of rejection standards, so the target had been met on the day it was set.
- **Check.** Blocks the merge: `pnpm test` runs `test/propose.test.ts` and `test/pipeline.int.test.ts`. They hold the limit of three proposals a week, that the engine never decides, and that the two kinds of approval are counted apart. They do not show that a maker used a rule.
- **Judge.** Krish, on each proposal. Nothing here may approve for him.
- **Last result.** 22 December: 2 taste rules and 48 floor groups for Make Your Mind Up, 2 older rules with no venture, 15 rules waiting for him (NOW.md).
- **Raise it.** Krish answers the 7 open Make Your Mind Up rules. Then give one maker the same brief with and without the rules, and record which he picks. Each draft is a paid model call.
- **Stop when.** A rule he approved changes nothing in ten pieces. Ask him to retire it.

### The rejection floor

- **Bar.** A standard he approved reaches makers with the words and the check he approved, and only an approved floor standard may block. A pattern is something he raised about two or more productions; a single complaint never goes to him as a rule.
- **Good.** The floor file of 23 December, `rejection-floor.json` in content-engine's config folder: 48 groups he decided, each with its words, its date and its members.
- **Bad.** 15 November: a run that knew nothing of his group decisions superseded 36 approved standards and rewrote the checks of 95 more (82ab074). content-engine #707 was closed unmerged.
- **Check.** Blocks the merge: `pnpm test` runs `test/rejection.int.test.ts` and `test/rejection-floor.test.ts`. They cover his decisions, his exact words and what may be published. They do not say whether a drafted standard is a fair reading of what he said.
- **Judge.** Krish decides groups. He approved 36 of the 48 on the floor as drafted and reworded 12.
- **Last result.** The file of 23 December holds 321 approved standards from 446 records; 23 may block.
- **Raise it.** Read `repeat_gate_passed_then_corrected` in the latest harness run (read live). Each one is a check that passed work he then corrected: bring him a sharper `how_to_check` for that standard. Then look at the 12 groups he reworded and change the drafting prompt where they share a fault. A new prompt revision drafts the whole floor again and costs model calls.
- **Stop when.** A month passes with no correction on something the floor already names.

### Claims

- **Bar.** One plain sentence about his work, backed by at least three different things he judged, for one venture, that he approves without rewording.
- **Good.** The claims behind the two rules above. Read live: `taste_claims`, status `approved`.
- **Bad.** 3 November: Make Your Mind Up's claims had filled with wishes about how the engine should work, which crowded out the taste he was meant to approve (4f668e0).
- **Check.** Blocks the merge: `pnpm test` runs `test/distil.test.ts` and `test/prompt-revisions.test.ts`. They hold every citation, his exact quote, one venture at a time, and a revision for each wording of the prompt. They do not test whether a claim is true.
- **Judge.** Krish, when the claim is proposed. His rewordings and rejections are the only right answers on record.
- **Last result.** 19 December: three proposals written, then the run was cut off at 15 minutes. The limit is now 60 and the first run under it is due on 26 December.
- **Raise it.** Confirm that run finished. Then build the frozen set from claims he has decided, kept outside this public repository, and score `distil-v3` on it before changing a word. Each scoring run is paid model calls; read the cost of one in Control Center's meter first.
- **Stop when.** Four of five claims in a month are approved as written.

### What enters the ledger

- **Bar.** Taste and creative preference only. Words filed as his are his, character for character, with where and when he typed them.
- **Good.** "The captions are misaligned and the font is tacky" in [the posting contract](TWO_WAY.md): kept whole as taste, and filed for the auditor too.
- **Bad.** 23 November: 109 defects had to be moved out of the rejection floor. Three days later 19 session reports were found to be no taste at all (b557277, 0e84efd, [log](history/LOG.md)).
- **Check.** Blocks the merge: `pnpm test` runs `test/report-sort.test.ts`, `test/defects.test.ts` and `test/session-reports.test.ts`. They use invented reports. A report worded in a way no rule expects can still be sorted wrongly, and nothing compares a transcription from his voice folder with its screenshot.
- **Judge.** The internal auditor, which reads what was sent away from taste. Nobody is set to read what stayed.
- **Last result.** Dry run of 26 November: 677 reports read, 19 left taste, 64 stayed as mixed.
- **Raise it.** Read the reports filed since 26 November that name both a problem and a judgement, and mark each one right or wrong by hand. Turn each wrong one into an invented example in `test/report-sort.test.ts`.
- **Stop when.** A read of 50 recent reports finds none misfiled.

### Card tagger

- **Bar.** Its first route is one he chooses, and one of its guessed reasons is one he taps, more often than his commonest route alone would score. His own words on a card outrank anything it sees.
- **Good.** Since `tag-v4` a card says which of his words its reading stood on (`facets.grounded_in`, 0d36c3c).
- **Bad.** 17 November: it had treated his own notes as a hint. "If I put actual feedback in the inspiration board as to why I like something, that is not really a guess is it?" (`src/tag/items.ts`).
- **Check.** Blocks the merge: `pnpm test` runs `test/tag-items.test.ts`, `test/style.test.ts`, `test/prompt-revisions.test.ts` and the tagger suite in `test/pipeline.int.test.ts`. They prove the plumbing and that the reading below counts correctly. No merge waits for the reading.
- **Judge.** Krish, by the route and the reason he picks. He sees the guess first, so agreement flatters it.
- **Last result.** Never measured. The first daily run after the change of 24 December records it: `tagger_routes_right` of `tagger_routes_judged`, beside `tagger_routes_right_if_constant`. Read live: `content_engine_runs`, job `taste_daily`.
- **Raise it.** Read `tagger_lately_routes` first. If it is 1, the last 20 guesses all named one route: open those cards before touching the prompt. Then compare the reading with the constant one. A new revision reads every card again, at most 60 a day, and each is a paid call.
- **Stop when.** It beats the constant by 20 points on 50 cards.

### Whys and signals

- **Bar.** Each answer of his becomes one to three reasons, and one tag for each separate thing he responded to. A phrase marked his is his words exactly. Anything else is labelled the model's guess.
- **Good.** The rule and its cases in `test/signals.test.ts`: a phrase that is not his words is kept as a guess with no phrase.
- **Bad.** 26 October: the explainer was told a card's kind as fact when the tagger had only guessed it (a51c7b5).
- **Check.** Blocks the merge: `pnpm test` runs `test/explain.test.ts`, `test/signals.test.ts` and `test/prompt-revisions.test.ts`. They hold whose words are whose. They do not show that a reason is the right one.
- **Judge.** Nobody yet. A wrong reason is seen only when a claim built on it reaches Krish.
- **Last result.** Never measured.
- **Raise it.** Take 20 answers where he typed a reason and also tapped one, hide the tap, and see how often the explainer lands on it. Then count the `other` labels in a daily dry run's preview and add the commonest to `src/signal/vocab.ts` by pull request.
- **Stop when.** `other` is under one signal in twenty for a month.

### Feedback cues

- **Bar.** Every use he names for an idea or a card reaches Sunday's plan in his words, once, and an answer he takes back takes its cue with it.
- **Good.** A press on the publish board that names a use becomes his own cue, with no model (18e9b36).
- **Bad.** 12 November: his Improve press was a use the reader did not know, so his note would have been counted as unread (f009bda).
- **Check.** Blocks the merge: `pnpm test` runs `test/feedback-cues.test.ts`. It covers every use the reader knows. A use Control Center adds is caught only live, as `cues_board_unread`.
- **Judge.** The Sunday session, which uses a cue or leaves it.
- **Last result.** 12 November dry run against live data: `cues_board_unread` 0. How many cues a piece used: read live, `feedback_cues`.
- **Raise it.** Count how many cues of the last month a piece used. If under a quarter, read ten that were ignored and say why before adding any new source.
- **Stop when.** `cues_board_unread` stays 0 and unused cues are ones he would not miss.

### Repeated corrections

- **Bar.** A correction he gives twice in a week is counted once per venture, linked to the standard that should have caught it, and never carries his words into the public harness.
- **Good.** 7 December: each repeat is traced to its floor standards and told whether the gate caught it (63bceb2).
- **Bad.** Until 19 December the job logged success and none of its counts, so a green run proved nothing (522da97).
- **Check.** Blocks the merge: `pnpm test` runs `test/repeats.test.ts`, `test/repeatStandards.test.ts` and `test/harness.test.ts`.
- **Judge.** ai-harness, which counts the repeats against its own North Star.
- **Last result.** The job succeeded on 21 December (NOW.md). Its counts: read live, job `taste_harness`.
- **Raise it.** Read the repeats linked to no standard (`repeat_checks_linked_none`). Each is a correction with nothing to stop it: put the missing standard in front of Krish through the floor.
- **Stop when.** Four weeks pass with no repeat.

### Pasted links and videos

- **Bar.** A link he pastes becomes one card, with his note on it, tagged from content-watcher's reading. A video's words are heard, or the card says why they were not after three tries.
- **Good.** A carousel folds into one card and a second run changes nothing (`test/links.test.ts`).
- **Bad.** 7 to 12 November: one image too large for the model failed the daily run every day (f009bda).
- **Check.** Blocks the merge: `pnpm test` runs `test/links.test.ts`, `test/understand.test.ts`, `test/watch.test.ts` and `test/transcribe.test.ts`. Run by hand: `LIVE_LINKS=1 npx vitest run test/live-links.test.ts` reads one real link from each of three platforms, read only and free.
- **Judge.** Krish, when the card he sees is the thing he pasted.
- **Last result.** Not recorded here. Read live: `requests_linked` and `waiting_for_reading`, job `taste_cards`.
- **Raise it.** Run the live link test and write its date here. Then measure how long a pasted link takes to become a card.
- **Stop when.** All three platforms pass and a card appears within the hour.

### Retrospective

- **Bar.** One choice that scored well and one that scored badly, each on at least two pieces, called an association and never a cause, and never about a topic.
- **Good.** With too few pieces it makes no claim and says so (`test/retro.test.ts`).
- **Bad.** None recorded.
- **Check.** Blocks the merge: `pnpm test` runs `test/retro.test.ts`.
- **Judge.** Krish decides each proposal. The numbers come from his own scores.
- **Last result.** Not recorded here. Read live: job `taste_retro`.
- **Raise it.** It needs scored pieces, and content-engine's North Star page says nothing has been published since 13 November. Leave the code alone until four new pieces are scored.
- **Stop when.** Now, until there are pieces to read.

### Run records and the weekly score

- **Bar.** Every run leaves a row that says what it did, a run that is cut off says so, and no number is written that was not read. The score that matters is corrections per published piece, and lower is better.
- **Good.** A quiet week scores as no reading, never 0 (`test/pipeline.int.test.ts`).
- **Bad.** 5, 12 and 19 December: the weekly job was cancelled and left no row and no cost (515eac9, 82ab889).
- **Check.** Blocks the merge: `pnpm test` runs `test/scoreboard.test.ts`, `test/meter.test.ts` and the cut-off test in `test/pipeline.int.test.ts`. Nothing raises an alarm when a scheduled run never starts; Control Center's done-check reads the rows.
- **Judge.** None needed: SQL computes every number.
- **Last result.** No run has been cut off between the fix and 22 December (NOW.md). The weekly score has had nothing to divide by since publishing stopped.
- **Raise it.** On or after 26 December, confirm the weekly run ends with status `ok`.
- **Stop when.** Four weekly runs in a row finish.

## The loop

[AGENTS.md](../AGENTS.md) owns the rules and [How it works](HOW_IT_WORKS.md) owns the stages. To raise a part:

1. Write an invented example that shows the fault, in the part's test file. Watch it fail. Never use his words: the repository is public.
2. Change one thing. If it is a prompt or an answer shape, give it a new revision and add its line in `test/prompt-revisions.test.ts`. A new tagger, signals or floor revision reads everything it covers again, which costs model calls.
3. Run `pnpm typecheck && pnpm test`. The database tests need a local Postgres; the comment at the top of `test/pipeline.int.test.ts` says how.
4. A dry run (`pnpm engine daily --dry-run --preview`) reads live data and writes nothing. It calls paid models unless you add `--no-model`.
5. Merging changes what the next scheduled run does. Read that run's row in `content_engine_runs`, then write the reading back here.

## Focus on

- Answers from Krish before more proposals: 15 were waiting on 22 December (NOW.md).
- Whether an approved rule changes a piece. `src/score/scoreboard.ts` computes corrections per published piece, and no one has compared work made with and without a rule.
- A weekly run that finishes. The first one with the longer limit is due on 26 December (515eac9).
- The repeat gate, tied to his own words and a definite check (Ruling, Krish, 7 December, 63bceb2).

## Avoid

- Counting floor groups as taste rules. It hid that only 2 rules had been approved (NOW.md).
- Filing defects as taste. They were cleaned out on 3, 23 and 26 November (4f668e0, b557277, 0e84efd).
- Letting a long job die without a record. It happened to the floor on 17 and 18 November (77cacc6) and to the weekly job three times in December.
- Sending approved rules to ai-harness by pull request. It is public, and Krish closed that route on 7 December (974cb35).
- Changing a prompt without a new revision. The distiller's wording changed on 28 October and 3 November with none (8b73a28, 4f668e0), so its older claims cannot be told apart.

## Misses that became checks

| Date | What got through | The check that stops it now |
|---|---|---|
| 26 October | A claim could be rewritten after Krish had seen it | `test/pipeline.int.test.ts` |
| 3 November | Wishes about the engine drafted as taste claims | `test/distil.test.ts` holds the instruction in the prompt. No check yet on what the model then drafts |
| 14 November | One venture's answer cut off, and its claims lost | `test/distil.test.ts` |
| 15 November | 36 approved standards dropped from the floor | `test/rejection.int.test.ts` |
| 23 November | Defects held as taste | `test/defects.test.ts` |
| 5 to 19 December | Weekly runs cancelled with no record | `test/pipeline.int.test.ts` |
| 19 December | A green harness log that showed nothing | `test/hygiene.test.ts` |
| 24 December | Prompts could change under their old revision | `test/prompt-revisions.test.ts` |
| 24 December | A tagger giving every card one answer would have looked healthy | The daily run counts it (`src/score/tagger.ts`). Nothing stops on it, because 20 saves of one kind in a row can be honest |

## Open

- **Krish:** answer the 7 open Make Your Mind Up rules. Nothing else moves the number.
- **Krish:** whether the number counts only taste rules, 4 today, or keeps floor groups with a higher target (NOW.md).
- **Krish:** whether a frozen set of his past verdicts may be kept in a private place. Each time it is used costs up to 100 paid model calls. Without it nobody can say whether a new tagger or distiller is better than the last.
- **Any session:** the tagger's first reading, from the first daily run after this merges.
- **Not provable here:** no verdict of any model reader is stored in this repository, so whether one of them always gives one answer can only be read live.
