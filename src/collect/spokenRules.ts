import type { Db } from '../db.ts'
import type { Evidence } from '../evidence.ts'
import { ventureOf } from '../venture.ts'

// The read-aloud rules Krish kept or reworded: content-engine's Sunday compiler turns the words he swaps out on camera
// (the three-way script audit, learning/_scriptAudit.ts, and the read-aloud deltas, learning/compile.ts) into
// proposals keyed spoken:*, and he keeps, rewords or turns each down on his list. Until now only content-engine's own
// script drafting read them (learning/spoken-rules.ts), so the words he rejected out loud reached no other voice.
// Read here as voice evidence for Make Your Mind Up, the same rows learning/spoken-rules.ts serves, read-only.
//
// Only his decision counts (AGENTS.md rule 4), and only his words count as words (rule 3): a rewording he typed
// (decision_note, written only on a 'corrected' decision) is krish_words, kept verbatim; a rule he kept as the engine
// worded it is krish_action, and the engine's wording is kept only as the recorded reason. A pattern he turned down is
// not read, and a decision only Krish can make is required by the table itself (decided_by = 'Krish').

/** The source these rows are written under. content-engine's taste_evidence_source_check must list it first. */
export const SPOKEN_SOURCE = 'spoken_rules' as const

export const SPOKEN_SQL = `
  select id, assertion, decision_note, status, decided_at::text as decided_at, scope->>'key' as key
  from public.mindmake_studio_learning_proposals
  where scope->>'key' like 'spoken:%' and status in ('approved', 'corrected') and decided_by = 'Krish'
  order by decided_at desc
  limit 500`

export interface SpokenRow {
  id: string; assertion: string; decision_note: string | null; status: string; decided_at: string; key: string
}

export function spokenEvidence(r: SpokenRow): Evidence {
  const his = r.status === 'corrected' && typeof r.decision_note === 'string' && r.decision_note.trim() !== ''
  return {
    source: SPOKEN_SOURCE, sourceRef: `spoken:${r.id}`, occurredAt: r.decided_at,
    attribution: his ? 'krish_words' : 'krish_action', polarity: 'likes', lane: 'voice', layer: null,
    title: r.key, excerpt: his ? r.decision_note : r.assertion,
    meta: { proposal_id: r.id, decision: r.status, reworded: his },
    venture: ventureOf(SPOKEN_SOURCE),
  }
}

export async function collectSpokenRules(db: Db): Promise<Evidence[]> {
  return (await db.query<SpokenRow>(SPOKEN_SQL)).map(spokenEvidence)
}

/**
 * Whether the ledger accepts this source yet. The source list is content-engine's check constraint, changed only by its
 * migration (AGENTS.md rule 7); until it lists the source a real run writes nothing and says so, and a dry run still
 * reads. A database with no such constraint accepts any source.
 */
export async function sourceAccepted(db: Db, source: string): Promise<boolean> {
  const rows = await db.query<{ def: string }>(
    `select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'taste_evidence_source_check'`,
  )
  return !rows.length || rows.some(r => r.def.includes(`'${source}'`))
}
