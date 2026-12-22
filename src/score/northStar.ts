import type { Db } from '../db.ts'
import { MYMU } from '../venture.ts'

// This engine's North Star reading (docs/NORTH_STAR.md, "read by this engine's daily run"): the rules Krish approved or
// reworded for Make Your Mind Up, cumulative, while each is live. The file's source counts every such decision, so
// north_star_approved is that figure as written. Two kinds of decision make it up, and one number hides which moved, so
// each is counted on its own: a taste rule the makers write from, and a rejection floor decision (one standard, or a
// group of them). Whether floor decisions belong in the number is Krish's to say; this only counts them apart.

export const NORTH_STAR_SQL = `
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
          -- A rule whose claim was retired or replaced is no longer read (taste_profile_current leaves it out too).
          and not exists (select 1 from public.taste_claims c where c.proposal_id = q.id and c.status in ('retired', 'superseded'))) p`

export type NorthStarCounts = Record<'north_star_approved' | 'north_star_taste_rules' | 'north_star_floor_decisions' | 'north_star_no_venture', number>

/** The reading, as run counts. It throws rather than return a 0 it did not read. */
export async function readNorthStar(db: Db): Promise<NorthStarCounts> {
  const [row] = await db.query<NorthStarCounts>(NORTH_STAR_SQL, [MYMU])
  if (!row) throw new Error('north star: no reading')
  return {
    north_star_approved: Number(row.north_star_approved), north_star_taste_rules: Number(row.north_star_taste_rules),
    north_star_floor_decisions: Number(row.north_star_floor_decisions), north_star_no_venture: Number(row.north_star_no_venture),
  }
}
