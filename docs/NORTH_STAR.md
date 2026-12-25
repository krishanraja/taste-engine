# North Star

Status: set (Ruling, Krish, 2026-11-29: he asked Claude to set it: "you set 3").
Owner: Krish Raja

Serves: the goal "The company runs without him" in Krish's goals (ai-harness `state/goals.yaml`), and through it the Ikigai's creative work: every maker in the fleet works from Krish's approved taste and his rejection floor, so he never explains his taste twice and a rejected mistake never returns.

Job: hold what Krish likes and rejects, so no maker asks twice.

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
