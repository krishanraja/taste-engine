# North Star

Status: set (Ruling, Krish, 2026-12-30: the number becomes the share of pieces he accepts first time, with corrections he gave twice beside it).
Owner: Krish Raja

Serves: the goal "Mindmake runs from day to day without him", which is one of Krish's goals (they are kept in ai-harness `state/goals.yaml`). It remembers what Krish likes and dislikes, so that he never has to explain his taste twice. The goal comes from this line of his Ikigai, which is his written purpose, in his own words: "A company he owns, delivered through the room."

Job: remember what Krish likes and what he rejects, so that no person or AI tool making something for him has to ask twice.

Krish never explains his taste twice: every maker in the fleet works from rules he approved, in his own words.

## The number

```yaml north-star-metric
metric: "Share of published pieces Krish accepts first time, with no correction"
unit: %
direction: up
target: 80
deadline: 2027-03-29
ladder_shape: front-loaded
source: "content-engine's record of published pieces joined to his corrections; read by this engine's daily run"
status: active
ladder: pending-baseline
```

## What counts

- A piece counts once content-engine records it as published, for the 28 days after. It is accepted first time when no correction of his is recorded against it: no edit of his own on the piece, and no dislike in his own words that names it.
- With nothing published in those 28 days there is no reading, never a 0.
- Read beside it, not in it: the corrections he gave twice in one week. A correction he has to repeat is the failure this engine exists to end.
- The number before this one, set on 29 November 2026, was a count of taste rules he had approved, with a target of 40 by 22 February 2027. Its source counted groups of rejection standards as rules, so it was met on the day it was set. The daily run still reports those counts, with no target.
