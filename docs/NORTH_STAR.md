# North Star

Status: set (Ruling, Krish, 2026-11-29: he asked Claude to set it: "you set 3").
Owner: Krish Raja

Serves: the goal "Mindmake runs from day to day without him", which is one of Krish's goals (they are kept in ai-harness `state/goals.yaml`). It remembers what Krish likes and dislikes, so that he never has to explain his taste twice. The goal comes from this line of his Ikigai, which is his written purpose, in his own words: "A company he owns, delivered through the room."

Job: remember what Krish likes and what he rejects, so that no person or AI tool making something for him has to ask twice.

Krish never explains his taste twice: every maker in the fleet works from rules he approved, in his own words.

## The number

```yaml north-star-metric
metric: "Taste rules Krish has approved that the makers read"
unit: count
direction: up
target: 40
deadline: 2027-02-22
ladder_shape: front-loaded
source: "content-engine mindmake_studio_learning_proposals, status approved or corrected with decided_by Krish, venture publication, cumulative; read by this engine's daily run"
status: active
ladder: pending-baseline
```

## What counts

- A rule counts once Krish approves or rewords it, and only while it is live (withdrawn rules drop out).
- A proposal he has not answered, or rejected, does not count. The model never approves a rule for him.
