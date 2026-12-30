# taste-engine

The ledger of Krish's taste. It keeps what he likes and dislikes, in his own words, works out why, and puts the
patterns to him as rules. Only the rules he approves reach the systems that write and make things for him. Each
venture keeps its own taste.

**The outcome:** Krish never explains his taste twice. **The number:** the share of published pieces he accepts first
time, with no correction (target and deadline: [`docs/NORTH_STAR.md`](docs/NORTH_STAR.md)), read beside the corrections
he gave twice in a week. So every run, change and session here exists to get what he said used by a maker the same day,
and to ask him only what is worth one answer. Today's reading, what is waiting for him and the next step:
[`NOW.md`](NOW.md).

In Krish's AI second brain it is an engine, the creative memory the makers work from: he never explains his taste
twice, and a mistake he rejected does not come back. Mostly it organises the mundane, carrying his corrections to every
maker so he need not repeat them; it also feeds the spark, bringing what he saved back to Sunday's plan as cues. Until
its rename it was called Inspiration House (`inspirationhouse`), and a few keys other repositories read still use that
name.

It holds **taste and creative preference only**: how a piece, a page, a voice or an idea should look, read, sound or
feel. Problems go to the internal auditor (below).

## Post to it

From any session, through the Control Center connector:

| What you have | Where it goes |
|---|---|
| His exact typed words about voice, design, a piece or an idea | `report_to_taste_engine`, kind `krish_words`, with `said_where` and `said_at`, and what they were about: the thing, what he was looking at and who it was for |
| A bare yes or a pick ("agreed", "A", "merge it") | **Nowhere**, unless you send what he said yes to as the subject. It teaches nothing by itself and is set aside |
| Text he pasted from another AI, a prompt, a log or a test listing | **Never as his words.** It is not his typing |
| Anything else about his taste (a paraphrase, what you noticed, how a piece did) | `report_to_taste_engine`, kind `observation`. Context only; it never counts toward a rule |
| A bug, a defect, a broken run, a missing token, an approval queue, how a session should behave | **Not here.** `record_harness_observation`, which the internal auditor reads |

The contract, with examples: [`docs/TWO_WAY.md`](docs/TWO_WAY.md). Words that do not say what they were about are kept
and held: they count toward nothing until a subject is known.

The engine also enforces this split. Every report is sorted by fixed rules (`src/collect/reportSort.ts`):

- **Taste** becomes evidence.
- **Not taste** never enters the ledger. It is a report about how a session, an engine or a pipeline behaved, or a
  session's own working notes. His words are filed as an incident for the auditor.
- **Mixed** names a problem and a judgement. It is kept whole as taste and also filed for the auditor, so neither half
  is lost.

The incidents land in content-engine's `engine_incidents`, which the internal auditor reads through Control Center's
`engine_failures` feed. The Rejections side applies the same rule to defects (`src/rejection/defects.ts`; Ruling,
Krish, 2026-11-23).

## Read from it

| Reader | How |
|---|---|
| Any session, in any repository, before it writes or makes anything for him | `get_approved_taste` with the repository (and the venture, from a repository that serves several). Form rules only; empty means none yet. His in-force instructions (the view `taste_in_force`) and the rules he approved for every venture (`scope.venture` `shared`) are kept here for the same tool to serve |
| content-engine | Reads approved claims while drafting and revising, never while judging |
| Make Your Mind Up's makers | The production floor: `config/rejection-floor.json` in content-engine, from the Rejections engine |

A rule exists only once Krish approves or rewords it. A lasting instruction he types is in force for its venture the
same day, in his exact words, until he strikes it. Nothing here decides for him.

## What it holds

1. **His words, whole.** Everything he typed, kept as written (`taste_evidence`).
2. **What each was about.** The thing, what he liked or disliked, and why, every phrase his own (`src/judge/`,
   `taste_judgements`). Words with no subject are held and do not count.
3. **Signals.** His words as countable tags from a fixed vocabulary (`src/signal/vocab.ts`, `taste_signals`).
4. **Claims.** Whys grouped into rules a writer could apply tomorrow. The week's questions go to him in one sitting of at
   most twelve, and nothing is asked twice.

The ceiling is what he saves and likes. The floor is what he rejected (`src/rejection/`).

## Its job in the fleet

It is the fleet's creative memory. It sets the ceiling from what he saves, the floor from what he rejects, brings
saved ideas back on Sunday as cues, and counts his repeated corrections for ai-harness's North Star.

| System | Reads from it or writes to it |
|---|---|
| Control Center | `report_to_taste_engine` files reports in; `get_approved_taste` serves approved rules; its clock (`api/_tasteClock.ts`) starts every run |
| content-engine | `scripts/floor.py` reads the floor (`config/rejection-floor.json`); `_taste.ts` reads approved claims while drafting; `feedback_cues` carries cues to Sunday's plan; `engine_incidents` takes what is not taste |
| ai-harness | `scripts/north-star.mjs` counts the repeats this engine sends, each summary naming what content-engine's repeat gate did before it (`caught`, `flagged_shipped`, `passed_then_corrected`, `no_check`), while each repeat's linked floor standards go to content-engine's `taste_repeat_checks` for that gate; approved rules are not proposed there (Ruling, Krish, 2026-12-07: ai-harness #340, the approved taste rules made public, is fine to close, now and in future) |
| internal-auditor | Reads the incidents through Control Center's `engine_failures` feed |
| content-watcher | Its readings (`content_reads`) and machine stills tag the cards, with no download |
| divergence-engine | Documented as taking the floor and cues as cliches (its `docs/WHEN-TO-USE.md`); not wired yet |

## Run it

```bash
pnpm install
pnpm typecheck && pnpm test
pnpm engine daily --dry-run --preview       # read only; the preview goes to preview/, which is gitignored
pnpm engine weekly --dry-run --preview
pnpm engine rejections --dry-run --preview
pnpm engine exam --dry-run                  # builds and counts the exam set; --model scores a reader and is paid
```

A dry run refuses every write. In a cloud session, route Node through the proxy:
`NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=<the proxy's CA bundle> pnpm engine daily --dry-run`.

Runs happen on GitHub Actions, started by Control Center's clock, and are recorded in content-engine's
`content_engine_runs` (`taste_daily`, `taste_weekly`, `taste_harness`, `taste_cards`, `taste_rejections`,
`taste_retro`). The tables
live in content-engine and change only by its migrations.

## Where the rest is

- [`AGENTS.md`](AGENTS.md): the rules every change keeps.
- [`NOW.md`](NOW.md): where it is right now.
- [`docs/NORTH_STAR.md`](docs/NORTH_STAR.md): the outcome, the number and what counts toward it.
- [`docs/HOW_IT_WORKS.md`](docs/HOW_IT_WORKS.md): every stage in detail, the schema, setup and the backstop.
- [`docs/TWO_WAY.md`](docs/TWO_WAY.md): the contract for posting to the ledger and reading from it.
- [`docs/QUALITY_MANUAL.md`](docs/QUALITY_MANUAL.md): what good means for each part, how it is checked and how to raise it. Read it before you change how a part reads, drafts or proposes.
- [`docs/HARNESS_CONTEXT.md`](docs/HARNESS_CONTEXT.md): the operating context ai-harness generates for this repository.
- [`docs/history/`](docs/history/): design records and older status, kept for reference.

The repository is public. Nothing Krish said is committed or logged; logs carry counts only.
