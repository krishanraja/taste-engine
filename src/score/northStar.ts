import type { Db } from '../db.ts'
import { MYMU } from '../venture.ts'
import { repeatedCorrections } from '../publish/repeats.ts'

// This engine's North Star reading (docs/NORTH_STAR.md, "read by this engine's daily run").
//
// The number (Ruling, Krish, 2026-12-30): the share of published pieces he accepts first time, with no correction.
// What can be read today: content-engine's pieces published in the trailing 28 days (content_ideas.published_at), and
// for each whether a correction of his is recorded against it. A correction is his own manual edit of the piece
// (content_edit_events, actor Krish, action manual_edit), a standing dislike in his own words that names the piece
// (taste_evidence, a session report whose subject is the piece), or, once the judge's table is there, a judgement that
// says he disliked that piece. A piece with none counts as accepted first time. Nothing here stamps when a piece was
// first shown to him, so "after first delivery" is read as "recorded against the piece at all", and a correction he
// typed in a chat that never named its piece is not joined to one: that is the gap reports now close by saying what
// they are about. With nothing published there is no reading, never a 0.
//
// Beside it, corrections he gave twice in a week (src/publish/repeats.ts), from the last whole week.
//
// The earlier number was a count of rules he approved or reworded for Make Your Mind Up. It is still counted, as plain
// counts with no target: every such decision, then taste rules and rejection floor decisions apart.

/** How far back a published piece counts toward the reading. */
export const NORTH_STAR_DAYS = 28

export const APPROVED_SQL = `
  select count(*) filter (where p.scope->>'venture' = $1)::int as north_star_approved,
         count(*) filter (where p.scope->>'venture' = $1 and not p.floor)::int as north_star_taste_rules,
         count(*) filter (where p.scope->>'venture' = $1 and p.floor)::int as north_star_floor_decisions,
         -- Approved before proposals named their venture. The makers read them; the source as written does not count them.
         -- Only this ledger's: the studio files its own suggestions in the same class with no venture and no source (retire
         -- an edit nobody keeps, content-engine api/learning/_patterns.ts), and no maker reads those.
         count(*) filter (where p.scope->>'venture' is null and p.scope->>'source' = 'taste_ledger')::int as north_star_no_venture
  from (select scope, coalesce(scope->>'source', '') in ('rejections', 'rejections_group') as floor
        from public.mindmake_studio_learning_proposals q
        where q.proposal_class = 'taste' and q.status in ('approved', 'corrected') and q.decided_by = 'Krish'
          -- His answer to two instructions that contradict settles which holds; it is not a rule a maker writes from.
          and coalesce(q.scope->>'source', '') <> 'taste_in_force_conflict'
          -- A rule whose claim was retired or replaced is no longer read (taste_profile_current leaves it out too).
          and not exists (select 1 from public.taste_claims c where c.proposal_id = q.id and c.status in ('retired', 'superseded'))) p`

/** Pieces published in the window, and those with a correction of his recorded against them. $1 now, $2 the days. */
export const firstTimeSql = (judged: boolean): string => `
  with published as (
    select i.id::text as id from public.content_ideas i
    where i.published_at is not null and i.published_at > $1::timestamptz - make_interval(days => $2::int) and i.published_at <= $1::timestamptz
  ), corrected as (
    select p.id from published p
    where exists (select 1 from public.content_edit_events ev
                  where ev.actor = 'Krish' and ev.action = 'manual_edit' and ev.subject_table = 'content_ideas' and ev.subject_id = p.id)
       or exists (select 1 from public.taste_evidence e
                  where e.attribution = 'krish_words' and e.polarity = 'dislikes' and e.withdrawn_at is null
                    and e.meta->>'subject_ref' = 'piece:' || p.id)
       ${judged ? `or exists (select 1 from public.taste_judgements j join public.taste_evidence e on e.id = j.evidence_id
                  where j.superseded_at is null and e.withdrawn_at is null and j.kind = 'taste' and j.verdict in ('disliked', 'mixed')
                    and j.about_kind = 'piece' and j.about_ref in (p.id, 'piece:' || p.id))` : ''}
  )
  select (select count(*) from published)::int as published, (select count(*) from corrected)::int as corrected`

export type ApprovedCounts = Record<'north_star_approved' | 'north_star_taste_rules' | 'north_star_floor_decisions' | 'north_star_no_venture', number>
export type NorthStarCounts = ApprovedCounts & Record<string, number>

/** The share, as a whole percentage, or null when nothing was published: no reading, never a 0. Pure. */
export function firstTimeShare(published: number, corrected: number): number | null {
  return published > 0 ? Math.round(((published - corrected) / published) * 100) : null
}

/** The reading, as run counts. It throws rather than return a 0 it did not read. */
export async function readNorthStar(db: Db, now: Date = new Date()): Promise<NorthStarCounts> {
  const [row] = await db.query<ApprovedCounts>(APPROVED_SQL, [MYMU])
  if (!row) throw new Error('north star: no reading')
  const counts: NorthStarCounts = {
    north_star_approved: Number(row.north_star_approved), north_star_taste_rules: Number(row.north_star_taste_rules),
    north_star_floor_decisions: Number(row.north_star_floor_decisions), north_star_no_venture: Number(row.north_star_no_venture),
  }
  const [there] = await db.query<{ judged: boolean; signals: boolean }>(
    `select to_regclass('public.taste_judgements') is not null as judged, to_regclass('public.taste_signals') is not null as signals`)
  const [pieces] = await db.query<{ published: number; corrected: number }>(firstTimeSql(Boolean(there?.judged)), [now.toISOString(), NORTH_STAR_DAYS])
  if (!pieces) throw new Error('north star: no reading')
  const published = Number(pieces.published)
  const corrected = Number(pieces.corrected)
  const share = firstTimeShare(published, corrected)
  counts.north_star_published_28d = published
  counts.north_star_corrected_28d = corrected
  counts.north_star_first_time_28d = published - corrected
  // The share is written only when there is one to read.
  if (share === null) counts.north_star_no_reading = 1
  else counts.north_star_first_time_pct = share
  // Beside it: corrections he gave twice in the last whole week. Left out, never a 0, while the signals are not there.
  if (there?.signals) counts.north_star_repeated_corrections = (await repeatedCorrections(db, now)).total
  return counts
}
