# Two-way: how a session reads Krish's taste and reports back

Every session, in every repository, reads his approved taste and reports his preferences through two Control Center
tools. This page is the contract. The design record of how it was built is
[`history/2026-10-26-two-way.md`](history/2026-10-26-two-way.md).

## Read

`get_approved_taste`, before writing or designing for him. Give the repository (owner/name), and the venture when the
repository serves several. It returns that venture's approved form rules, never another venture's. Empty means none
yet: never invent one.

Two more things are his to read back, and this engine keeps both where Control Center reads them:

- **`in_force`**: the lasting instructions he typed, in his exact words, each with what it was about and when he said
  it (the view `taste_in_force`). An instruction is in force for its venture the day he types it, until he strikes it.
  Only he can strike one.
- **Rules for every venture**: an approved rule whose `scope.venture` is `shared`. Every venture reads these beside its
  own.

## Report

`report_to_taste_engine`, for taste and creative preference only.

- **`krish_words`**: his exact words, copied verbatim from a message he typed, with `said_where` and `said_at`. Only
  these count toward a rule. Never tidy, shorten or paraphrase them.
- **`observation`**: anything else about his taste (a paraphrase, a quote someone else wrote down, how a piece did).
  Context only.

Pick the lane: `strategy` (what to make), `production` (how it looks and is cut), `visibility` (rooms and stages),
`voice` (how it is written and said).

### What a report of his words must carry

His words alone are not enough: the engine files what they were about, what he liked or disliked, and why (Ruling,
Krish, 2026-12-30). So send, with the words:

| Field | What it says |
|---|---|
| `about.label` | One plain line naming the thing: "The cover of the chips carousel", never an id by itself |
| `about.kind` | `piece`, `draft`, `title`, `card`, `idea`, `page`, `screen`, `asset`, `proposal`, `brand` or `other` |
| `about.ref` | A link, a path or an id for it (`piece:<id>`, `card:<id>`, `idea:<id>`, a URL), when there is one |
| `about.part` | The element he judged: the cover, the captions, the opening line |
| `shown` | Up to 1,500 characters of what he was looking at when he said it |
| `reader` | Who the work was for, when he said |
| `standing` | `lasting` when his words say it holds from now on, `one_off` when it is a steer for this one thing; leave it out when you cannot tell |

They travel in the report's `meta` (`meta.about`, `meta.shown`, `meta.reader`, `meta.standing`). The older `subject`
and `subject_ref` still name the subject when that is all a session has.

A report's words are never edited after it is filed. Context recovered later may be added to its `meta`: a subject
matched to the conversation he said it in (`meta.about` with `origin: "transcript"`, and `meta.shown`), or only the
session's title (`meta.session_title`) and the titles of the work that session made around then (`meta.session_work`),
with `meta.recovered` saying where it came from (`from`: `archive`, `session_title` or `session_work`) and on what day.

Three things are never filed as his words:

- **A bare yes or a pick** ("yes", "agreed", "A", "approve direction", "merge it"). Send what he said yes to as the
  subject, with his words, or send nothing.
- **Text he pasted from another AI**, a prompt, a report, a log or a test listing. It is not his typing.
- **Words about nothing in particular.** A lasting instruction can stand without a subject ("never put a question mark
  in a title"); anything else with no subject is kept and held, and counts toward nothing.

## What does not belong here

Anything that is not taste goes to the internal auditor through `record_harness_observation`:

- something broke, failed or misfired: a bug, a crash, a run that failed, a page that does not load or save
- how a session, engine or pipeline should behave: approvals, tokens, error reporting, branches, merges, deploys
- a session's own working notes: file paths, code, test results

| Report | Goes to |
|---|---|
| "The cover feels cheap, make it bolder" | taste, `krish_words` |
| "The captions are misaligned and the font is tacky" | taste, and an incident for the auditor (mixed) |
| "Stop asking me for approvals, just run it" | auditor, `record_harness_observation` |
| "If anything fails, give me the exact error in one line" | auditor, `record_harness_observation` |

The engine enforces the split. A report that is not taste never enters the ledger: its words go to content-engine's
`engine_incidents`, which the auditor reads (`src/collect/reportSort.ts`). The sort uses fixed rules and keeps a
report as taste whenever it also carries a judgement.

## What happens to a report

The daily run files each report once (`src/collect/sessionReports.ts`): his words become `krish_words` evidence under
the report's venture, an observation becomes context, and a use his words name for an idea or a card becomes a feedback
cue. A report from a repository with no venture is held, never filed under a guess. A report of his words without where
or when is refused.

The same run then judges each thing he typed (`src/judge/judge.ts`):

| What arrived | What it becomes |
|---|---|
| His words, with what they were about | `anchored`: counts toward a rule |
| His words that name the thing themselves ("the cover is too busy") | `partial`: counts, with the subject marked as read from his words |
| A lasting instruction about taste | In force the same day, in his exact words, read back as `in_force` |
| His words with no subject | `unanchored`: kept, held, counted toward nothing |
| A bare yes, pasted machine text, or how he wants to be worked with | `set_aside`: never taste evidence. How he wants to be worked with still reaches ai-harness as counts |

Every phrase kept as his is his words character for character, and anything shaped like a key, a token, an address or
a long number is never stored.
