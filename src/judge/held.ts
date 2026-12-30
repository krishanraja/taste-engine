import type { Db } from '../db.ts'

// Which of his words count. The judge (src/judge/judge.ts) grades each thing he typed: `anchored` and `partial` say what
// they were about and what he thought; `unanchored` has no subject and is held; `set_aside` is not taste, not his words
// or has nothing to learn from (Ruling, Krish, 2026-12-30: feedback with no subject is held and does not count).
//
// A held row is never deleted or withdrawn. It is only left out of every read that counts his words toward a why, a
// signal, a claim, a shared rule or a floor standard. A row with no judgement yet counts as it always did, so nothing
// changes before content-engine's taste_judgements migration is applied, or for a row the judge has not reached.

/** The grades that never count. */
export const HELD_GRADES = ['unanchored', 'set_aside'] as const

/** Whether content-engine's taste_judgements table is there. Every reader asks first: a query that names a missing
 *  table fails whole, and no run may fail because the migration is not applied yet. */
export async function judgementsThere(db: Db): Promise<boolean> {
  const [reg] = await db.query<{ ok: boolean }>(`select to_regclass('public.taste_judgements') is not null as ok`)
  return Boolean(reg?.ok)
}

/** SQL: the evidence row `alias` has a current judgement that holds it. */
export function heldSql(alias: string): string {
  return `exists (select 1 from public.taste_judgements hj where hj.evidence_id = ${alias}.id and hj.superseded_at is null
            and hj.grade in ('${HELD_GRADES.join("', '")}'))`
}

/** The clause a counting read adds for the evidence row `alias`: nothing while the table is missing. */
export function countsWhenJudged(alias: string, there: boolean): string {
  return there ? ` and not ${heldSql(alias)}` : ''
}

/**
 * The same hold for one signal `s` of the evidence row `alias`, with the one carve-out the signals stage keeps: a row
 * about how he wants to be worked with is set aside as taste, but its workflow signals still stand, because ai-harness
 * counts them as repeated corrections (src/publish/repeats.ts) exactly as before.
 */
export function signalHeldSql(alias: string, signal: string): string {
  return `exists (select 1 from public.taste_judgements hj where hj.evidence_id = ${alias}.id and hj.superseded_at is null
            and hj.grade in ('${HELD_GRADES.join("', '")}') and not (hj.kind = 'way_of_working' and ${signal}.kind = 'workflow'))`
}
