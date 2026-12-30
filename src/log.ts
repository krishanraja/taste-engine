// This repository is public, and so are its Actions logs. A log line carries
// counts, ids, stage names and error classes, never Krish's words or what a
// claim says. The allowlist is the rule; anything else is dropped.
const ALLOWED = new Set([
  'stage', 'source', 'job', 'status', 'run_id', 'dry_run',
  'seen', 'written', 'skipped', 'failed', 'items', 'whys', 'claims',
  'proposed', 'eligible', 'synced', 'metrics', 'week', 'ms', 'error_class',
  'drafted', 'resolved', 'retired', 'code', 'hint',
  // Linking the links he pasted to their cards, and the cards job (src/tag/links.ts).
  'requests_linked', 'slides_folded', 'notes_kept', 'waiting_for_reading',
  // How the weekly proposals are moving (src/publish/propose.ts, throughputOf).
  'proposals_open', 'proposals_oldest_open_days', 'days_since_last_decision',
  // Whether the harness job sent the week's reading, and which clock started a run (a fixed name, 'control-center').
  'reading_marker_sent', 'clock',
  // A weekly proposal slot never spent on a paused venture, and a run that was cut off (counts only).
  'held_paused', 'cut_off',
  // The judge stage (src/judge/judge.ts): its table not applied yet, and in-force instructions that contradict.
  'judgements_table_missing', 'in_force_conflicts',
])

export function safeFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(fields)) {
    // Per-source and per-stage counters are numbers, so they are safe by shape.
    // venture_mismatch is the proof a dry run gives that the code and the backfill agree, so a dry run's log shows it.
    // The harness job's repeat counters (src/publish/repeats.ts, repeatStandards.ts) were dropped here until 2026-12-19,
    // so its log said status ok and nothing else: whether it read, wrote or sent anything could not be told from it.
    const counter = /^(seen|new|items|explain|distil|score|evidence|cues|signals|rejections|reports|venture|meter|retro|repeat|repeated|north_star|tagger|judge|sitting|exam)_[a-z_]+$/.test(k) && typeof v === 'number'
    if (!ALLOWED.has(k) && !counter) continue
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v
    else if (typeof v === 'string') out[k] = v.length <= 80 ? v : `${v.slice(0, 77)}...`
  }
  return out
}

export function log(fields: Record<string, unknown>): void {
  console.log(JSON.stringify(safeFields(fields)))
}
