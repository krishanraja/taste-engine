import type { Db } from '../db.ts'
import { TAG_PROMPT_REV } from '../tag/items.ts'

// How the tagger's guesses compare with what Krish then chose (docs/QUALITY_MANUAL.md, "Card tagger"). Computed by SQL
// from the cards, with no model call, so every daily run takes it.
//
// A guess counts only when it was made on the current tagger revision, before he first answered the card, and with none
// of his words on the card in front of it (facets.grounded_in is empty). He does see the guess before he answers, so
// agreement flatters the tagger: the reading compares one revision with the next and is no proof of taste.
//
// A tagger that gives one answer to everything can still agree with him often. Two counts show it: how often his
// commonest route alone would have been right, and how many different routes the last LATELY guesses named.

export const LATELY = 20

export const TAGGER_SQL = `
  with guesses as (
    select predicted_route as guess, tagged_at, first_answered_at, answered_at, picked_likes,
           case when cardinality(routes) > 0 then routes when route is not null then array[route] else '{}'::text[] end as his,
           case when jsonb_typeof(predicted->'why_like') = 'array'
                then array(select jsonb_array_elements_text(predicted->'why_like')) else '{}'::text[] end as whys,
           case when jsonb_typeof(facets->'grounded_in') = 'array' then jsonb_array_length(facets->'grounded_in') else 0 end as his_words
    from public.inspiration_items
    where predicted_route is not null and tag_rev = $1 and dismissed_at is null
  ), judged as (
    select * from guesses where answered_at is not null and tagged_at < first_answered_at and his_words = 0
  ), routed as (select * from judged where cardinality(his) > 0),
  latest as (select guess from guesses order by tagged_at desc limit $2)
  select (select count(*) from routed)::int as tagger_routes_judged,
         (select count(*) from routed where guess = any(his))::int as tagger_routes_right,
         (select coalesce(max(n), 0) from (select count(*) as n from routed, unnest(his) as r group by r) c)::int as tagger_routes_right_if_constant,
         (select count(*) from latest)::int as tagger_lately_guessed,
         (select count(distinct guess) from latest)::int as tagger_lately_routes,
         (select count(*) from judged where cardinality(whys) > 0)::int as tagger_whys_offered,
         (select count(*) from judged where picked_likes && whys)::int as tagger_whys_picked`

export const TAGGER_COUNTS = ['tagger_routes_judged', 'tagger_routes_right', 'tagger_routes_right_if_constant',
  'tagger_lately_guessed', 'tagger_lately_routes', 'tagger_whys_offered', 'tagger_whys_picked'] as const
export type TaggerCounts = Record<typeof TAGGER_COUNTS[number], number>

/** The reading, as run counts. A read that fails throws: never a 0 it did not read. */
export async function readTagger(db: Db): Promise<TaggerCounts> {
  const [row] = await db.query<TaggerCounts>(TAGGER_SQL, [TAG_PROMPT_REV, LATELY])
  if (!row) throw new Error('tagger: no reading')
  return Object.fromEntries(TAGGER_COUNTS.map(k => [k, Number(row[k])])) as TaggerCounts
}
