import type { Db } from '../db.ts'
import { countsAsSignal } from '../evidence.ts'
import { contentHash } from '../hash.ts'
import { countsWhenJudged, judgementsThere } from '../judge/held.ts'
import { readConflicts, type Conflict } from '../judge/judge.ts'
import { VOCAB, type Dimension } from '../signal/vocab.ts'
import { MYMU, PAUSED_VENTURES, ventureName, type Venture } from '../venture.ts'

// One sitting a week, and nothing asked twice (Rulings, Krish, 2026-12-30: one sitting of the distinct open questions
// replaces the waiting taste proposals; nothing is asked twice; the engine asks him only when it generalises or when
// two of his statements conflict; a taste test he has stated in three ventures is offered to him once for all of them).
//
// Every question goes through the learning proposals door that already exists (mindmake_studio_learning_proposals,
// class taste). He decides there; this engine never sets a decision. The week's questions share one batch,
// `taste-sitting-<Monday>`, of at most SITTING_MAX, filled in this order:
//   1. the questions still waiting from earlier weeks, oldest first: the same rows, moved into this week's sitting and
//      never filed again (a duplicate of one is left where it is);
//   2. two standing instructions of his that contradict (src/judge/judge.ts): both stay in force until he strikes one;
//   3. a taste test he has stated in three or more ventures, offered once for all of them (scope.venture 'shared');
//   4. new claims, form first.
// Each proposal names its venture (scope.venture), so every door can label it and every reader filter by it. A paused
// venture's questions wait where they are. This replaced the cap of three new claims a week.

export function mondayOf(d: Date): string {
  const day = (d.getUTCDay() + 6) % 7
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day))
  return m.toISOString().slice(0, 10)
}

/** The most questions one week's sitting holds, counting those he has already answered this week. */
export const SITTING_MAX = 12
export const sittingBatch = (now: Date): string => `taste-sitting-${mondayOf(now)}`
/** The venture a rule for every venture is filed under: every reader of one venture's approved taste also reads it. */
export const SHARED = 'shared'
/** A shared taste test needs his own words on it in at least this many ventures. */
export const SHARED_MIN_VENTURES = 3
/** The proposals this engine files into the sitting, by scope.source. */
export const SITTING_SOURCES = ['taste_ledger', 'taste_in_force_conflict'] as const

/** A statement as two of them are compared: lower case, with every run of other characters one space. The same in SQL
 *  and in code (claimFingerprint in src/distil/claims.ts normalises the same way). */
export const normSql = (expr: string): string => `btrim(regexp_replace(lower(${expr}), '[^a-z0-9_]+', ' ', 'g'))`
export const norm = (text: string): string => text.toLowerCase().replace(/[^a-z0-9_]+/g, ' ').trim()

/** A proposal that still asks, or was answered: open, approved, reworded or rejected. One only folded into another
 *  (superseded) is neither. */
const ASKED_STATUS = `('proposed', 'approved', 'corrected', 'rejected')`

export interface Eligible {
  id: string; venture: string; fingerprint: string; lane: string; layer: string | null; kind: string
  statement: string; krish: string | null; means: string; flip_rule: string
  evidence_ids: string[]; counterexample_ids: string[]; support_n: number; counter_n: number
  confidence: number; days: number
  /** Distinct things he judged that still count behind the claim: those the judge holds are left out. */
  counted: number
}

// Eligible: enough of his own evidence, spread over at least two days, and never asked before. Form claims first: they
// are the ones a reader may use. A cited row counts its day while any version of the same entry still stands, the rule
// support uses (content-engine 20261110): an answer he changed keeps its day, and only his Undo, which withdraws every
// version, takes it away. His quote goes with the claim only while the very row it quotes still stands.
//
// Never asked before: no proposal of the same venture, open or decided, of any age, is the same claim (its fingerprint)
// or says the same thing (its statement, normalised). A proposal filed before proposals named their venture is Make
// Your Mind Up's. Once the judge's table is there, a row it holds counts neither a day nor toward the three.
export const eligibleSql = (judged: boolean): string => `
  select c.id::text, c.venture, c.fingerprint, c.lane, c.layer, c.kind, c.statement,
         case when exists (select 1 from public.taste_evidence k where k.id = c.krish_source_id and k.withdrawn_at is null and ${countsAsSignal('k')})
              then c.krish end as krish,
         c.means, c.flip_rule,
         c.evidence_ids::text[] as evidence_ids, c.counterexample_ids::text[] as counterexample_ids,
         c.support_n, c.counter_n, c.confidence::float as confidence,
         (select count(distinct e.occurred_at::date)::int from public.taste_evidence e
          where e.id = any(c.evidence_ids) and e.attribution in ('krish_words', 'krish_action') and ${countsAsSignal('e')}${countsWhenJudged('e', judged)}
            and exists (select 1 from public.taste_evidence s
                        where s.source = e.source and s.source_ref = e.source_ref and s.withdrawn_at is null)) as days,
         ${judged ? `(select count(distinct (e.source, e.source_ref))::int from public.taste_evidence e
          where e.id = any(c.evidence_ids) and e.attribution in ('krish_words', 'krish_action') and ${countsAsSignal('e')}${countsWhenJudged('e', true)}
            and exists (select 1 from public.taste_evidence s
                        where s.source = e.source and s.source_ref = e.source_ref and s.withdrawn_at is null))` : 'c.support_n'} as counted
  from public.taste_claims c
  where c.status = 'candidate' and c.support_n >= 3
    and not exists (
      select 1 from public.mindmake_studio_learning_proposals p
      where p.proposal_class = 'taste' and p.status in ${ASKED_STATUS}
        and coalesce(p.scope->>'venture', '${MYMU}') = c.venture
        and (exists (select 1 from public.taste_claims o
                     where o.proposal_id = p.id and o.venture = c.venture and o.fingerprint = c.fingerprint)
             or ${normSql(`p.proposed_change->>'statement'`)} = ${normSql('c.statement')}))
  order by (c.kind = 'form') desc, c.confidence * c.support_n desc, (c.lane = 'production') desc`

/** The query as it runs before content-engine's taste_judgements migration is applied. */
export const ELIGIBLE_SQL = eligibleSql(false)

/** One open question of an earlier week, as the sitting reads it. */
interface Waiting { id: string; venture: string | null; batch: string; key: string }

// Open questions this engine filed in an earlier batch, oldest first (a Map keeps a key's first place and its last row). `key` is what makes two of them the same
// question: the venture and the statement, or the pair of instructions a conflict is about.
const WAITING_SQL = `
  select p.id::text, p.scope->>'venture' as venture, p.weekly_batch_id as batch,
         coalesce(p.scope->>'venture', '${MYMU}') || '|' ||
           coalesce(p.scope->>'conflict_key', ${normSql(`coalesce(p.proposed_change->>'statement', p.assertion)`)}) as key
  from public.mindmake_studio_learning_proposals p
  where p.proposal_class = 'taste' and p.status = 'proposed' and p.scope->>'source' = any($1::text[])
    and p.weekly_batch_id <> $2
  order by p.created_at, p.id`

/** A taste test stated in several ventures: one signal tag and polarity, with his own words behind it in each. */
export interface SharedCandidate {
  attribute: string; dimension: string; polarity: 'likes' | 'dislikes'
  ventures: string[]; evidence_ids: string[]; evidence_n: number
}

// His own words only (origin krish), craft only (a subject is never taste a reader sees, and a workflow tag is not
// taste), a fixed slug only, on rows that stand and count. One row per tag and polarity, with the ventures behind it.
export const sharedSql = (judged: boolean): string => `
  select s.attribute, s.dimension, s.polarity,
         array_agg(distinct e.venture order by e.venture) as ventures,
         (array_agg(distinct e.id::text))[1:100] as evidence_ids,
         count(distinct e.id)::int as evidence_n
  from public.taste_signals s
  join public.taste_evidence e on e.id = s.evidence_id
  where s.superseded_at is null and s.origin = 'krish' and s.kind = 'form' and s.attribute not like '%.other'
    and e.attribution = 'krish_words' and e.withdrawn_at is null and ${countsAsSignal('e')}${countsWhenJudged('e', judged)}
  group by s.attribute, s.dimension, s.polarity
  having count(distinct e.venture) >= $1
  order by count(distinct e.venture) desc, count(distinct e.id) desc, s.attribute, s.polarity`

/** The shared test in plain words, from the vocabulary's own meaning of the tag: no model writes it. Null for a tag the
 *  vocabulary no longer holds. */
export function sharedStatement(c: Pick<SharedCandidate, 'attribute' | 'dimension' | 'polarity'>): string | null {
  const slug = c.attribute.split('.')[1] ?? ''
  const meanings = Object.hasOwn(VOCAB, c.dimension) ? VOCAB[c.dimension as Dimension] : null
  const meaning = meanings && Object.hasOwn(meanings, slug) ? meanings[slug]! : null
  if (!meaning) return null
  const on = c.dimension.replace(/_/g, ' ')
  return c.polarity === 'likes'
    ? `In every venture, on ${on}: ${meaning}.`
    : `In every venture, on ${on}, never get this wrong: ${meaning}.`
}

/** The candidates worth one question: stated in enough ventures, and not pulling both ways across them. Pure. */
export function sharedCandidates(rows: SharedCandidate[], min = SHARED_MIN_VENTURES): SharedCandidate[] {
  const enough = rows.filter(r => r.ventures.length >= min)
  return enough.filter(r => !enough.some(o => o.attribute === r.attribute && o.polarity !== r.polarity))
}

export const conflictKey = (c: Conflict): string => contentHash([c.older.evidence_id, c.newer.evidence_id].sort())

/**
 * The question two contradicting instructions put to him. Both are his own words, shown so he can say which holds. His
 * answer changes nothing here: only his own strike takes an instruction out of force, so the question says so.
 */
export function conflictQuestion(c: Conflict): string {
  const on = c.newer.about_part ? ` about ${c.newer.about_part}` : ''
  const day = (iso: string) => iso.slice(0, 10)
  return `Two standing instructions of yours for ${ventureName(c.venture)}${on} pull opposite ways. On ${day(c.older.said_at)} you said: "${c.older.instruction}". On ${day(c.newer.said_at)} you said: "${c.newer.instruction}". Both stay in force until you strike one. Strike the one that no longer holds, then approve this. Reject it if both hold.`
}

/** What a claim rests on, for the proposal: ids and labels, never his words. A label is shown only when the session
 *  or the source gave it; one the model named is its guess, and where it quoted his words it would be a second quote. */
interface RestsOn { evidence_id: string; source: string; said_on: string; kind: string | null; label: string | null; part: string | null }

async function restsOn(db: Db, evidenceIds: string[], judged: boolean): Promise<RestsOn[]> {
  if (!evidenceIds.length) return []
  return db.query<RestsOn>(
    judged
      ? `select e.id::text as evidence_id, e.source, to_char(e.occurred_at at time zone 'UTC', 'YYYY-MM-DD') as said_on, j.about_kind as kind,
                case when j.about_origin in ('session', 'source', 'transcript') then j.about_label end as label, j.about_part as part
         from public.taste_evidence e
         left join public.taste_judgements j on j.evidence_id = e.id and j.superseded_at is null
         where e.id = any($1::uuid[])
         order by (j.grade = 'anchored') desc nulls last, e.occurred_at desc, e.id limit 5`
      : `select e.id::text as evidence_id, e.source, to_char(e.occurred_at at time zone 'UTC', 'YYYY-MM-DD') as said_on,
                null::text as kind, null::text as label, null::text as part
         from public.taste_evidence e where e.id = any($1::uuid[]) order by e.occurred_at desc, e.id limit 5`,
    [evidenceIds],
  )
}

export interface ProposeResult {
  /** New claims ready to be asked, and how many of them this run put to him. */
  eligible: number; proposed: number
  /** Questions already in this week's sitting before this run. */
  already_this_week: number
  held_paused: number
  /** Waiting questions of earlier weeks moved into this week's sitting. */
  carried: number
  /** Contradicting pairs of in-force instructions, and those put to him this run. */
  conflicts: number; conflicts_asked: number
  /** Taste tests stated in three or more ventures, and those put to him this run. */
  shared: number; shared_asked: number
  /** Questions in this week's sitting after this run. */
  sitting: number
}

const INSERT_PROPOSAL = `
  insert into public.mindmake_studio_learning_proposals
    (weekly_batch_id, proposal_class, assertion, scope, evidence_event_ids,
     independent_session_count, independent_job_count, counterexamples, regression_cases, proposed_change)
  values ($1, 'taste', $2, $3::jsonb, array(select jsonb_array_elements_text($4::jsonb))::uuid[],
          $5, 0, $6::jsonb, $7::jsonb, $8::jsonb)
  returning id`

export async function propose(db: Db, now: Date, write = true, paused: readonly Venture[] = PAUSED_VENTURES): Promise<ProposeResult> {
  const batch = sittingBatch(now)
  const judged = await judgementsThere(db)
  const [{ n: already }] = await db.query<{ n: number }>(
    `select count(*)::int as n from public.mindmake_studio_learning_proposals
     where weekly_batch_id = $1 and scope->>'source' = any($2::text[])`,
    [batch, [...SITTING_SOURCES]],
  ) as [{ n: number }]
  let room = Math.max(0, SITTING_MAX - Number(already))

  // 1. What is still waiting from earlier weeks, each question once, the longest waiting first. Where the same question
  // was filed more than once, it keeps the place of its oldest filing and the newest row is the one moved.
  const byKey = new Map<string, Waiting>()
  for (const w of await db.query<Waiting>(WAITING_SQL, [[...SITTING_SOURCES], batch])) byKey.set(w.key, w)
  const waiting = [...byKey.values()].filter(w => !paused.includes(w.venture ?? MYMU))
  const carry = waiting.slice(0, room)
  room -= carry.length

  // 2. In-force instructions that contradict, each pair asked once.
  const pairs = (await readConflicts(db)).filter(c => !paused.includes(c.venture))
  const askedPairs = new Set(pairs.length ? (await db.query<{ key: string }>(
    `select scope->>'conflict_key' as key from public.mindmake_studio_learning_proposals
     where proposal_class = 'taste' and status in ${ASKED_STATUS} and scope->>'conflict_key' = any($1::text[])`,
    [pairs.map(conflictKey)],
  )).map(r => r.key) : [])
  const newPairs = pairs.filter(c => !askedPairs.has(conflictKey(c))).slice(0, room)
  room -= newPairs.length

  // 3. A taste test stated in three or more ventures, offered once for all of them.
  const [sig] = await db.query<{ ok: boolean }>(`select to_regclass('public.taste_signals') is not null as ok`)
  const candidates = sig?.ok ? sharedCandidates((await db.query<SharedCandidate>(sharedSql(judged), [SHARED_MIN_VENTURES])))
    .flatMap(c => { const statement = sharedStatement(c); return statement ? [{ ...c, statement }] : [] }) : []
  const askedShared = candidates.length ? await db.query<{ attribute: string | null; polarity: string | null; statement: string | null }>(
    `select scope->>'attribute' as attribute, scope->>'polarity' as polarity, ${normSql(`coalesce(proposed_change->>'statement', assertion)`)} as statement
     from public.mindmake_studio_learning_proposals
     where proposal_class = 'taste' and status in ${ASKED_STATUS} and scope->>'venture' = $1`,
    [SHARED],
  ) : []
  const newShared = candidates
    .filter(c => !askedShared.some(a => (a.attribute === c.attribute && a.polarity === c.polarity) || a.statement === norm(c.statement)))
    .slice(0, room)
  room -= newShared.length

  // 4. New claims. A paused venture's claims wait where they are: a question about it would take a place from a live one.
  const ready = (await db.query<Eligible>(eligibleSql(judged))).filter(c => c.days >= 2 && Number(c.counted) >= 3)
  const eligible = ready.filter(c => !paused.includes(c.venture))
  const chosen = eligible.slice(0, room)

  const result: ProposeResult = {
    eligible: eligible.length, proposed: chosen.length, already_this_week: Number(already), held_paused: ready.length - eligible.length,
    carried: carry.length, conflicts: pairs.length, conflicts_asked: newPairs.length, shared: candidates.length, shared_asked: newShared.length,
    sitting: Number(already) + carry.length + newPairs.length + newShared.length + chosen.length,
  }
  if (!write) return result

  if (carry.length) {
    // The same rows, never filed again: only the batch changes, and the batch each first waited in is kept beside it.
    await db.query(
      `update public.mindmake_studio_learning_proposals p
       set weekly_batch_id = $1, scope = p.scope || jsonb_build_object('carried_from', coalesce(p.scope->>'carried_from', p.weekly_batch_id))
       where p.id = any($2::uuid[]) and p.status = 'proposed'`,
      [batch, carry.map(w => w.id)], { write: true },
    )
  }
  for (const c of newPairs) {
    await db.query(INSERT_PROPOSAL, [
      batch,
      conflictQuestion(c).slice(0, 1600),
      JSON.stringify({ key: 'taste:in_force', level: 'global', source: 'taste_in_force_conflict', venture: c.venture, conflict_key: conflictKey(c) }),
      JSON.stringify([c.older.evidence_id, c.newer.evidence_id]),
      2,
      JSON.stringify([]),
      JSON.stringify([{ flip_rule: 'He strikes one of the two instructions, or says both hold.' }]),
      JSON.stringify({
        kind: 'in_force_conflict', topic: c.newer.topic, part: c.newer.about_part,
        rests_on: [c.older, c.newer].map(i => ({ judgement_id: i.id, evidence_id: i.evidence_id, said_on: i.said_at.slice(0, 10), sense: i.sense,
          kind: i.about_kind, part: i.about_part, label: i.about_origin === 'model_guess' ? null : i.about_label })),
      }),
    ], { write: true })
  }
  for (const c of newShared) {
    const names = c.ventures.map(ventureName).join(', ')
    await db.query(INSERT_PROPOSAL, [
      batch,
      `${c.statement} (You have said this in ${c.ventures.length} ventures: ${names}.)`.slice(0, 1600),
      JSON.stringify({ key: `taste:${c.dimension}`, level: 'global', source: 'taste_ledger', venture: SHARED, kind: 'form', layer: c.dimension,
        attribute: c.attribute, polarity: c.polarity, shared_from: c.ventures }),
      JSON.stringify(c.evidence_ids.slice(0, 100)),
      c.ventures.length,
      JSON.stringify([]),
      JSON.stringify([{ flip_rule: 'He says the opposite for one of these ventures.' }]),
      JSON.stringify({ kind: 'shared', statement: c.statement, attribute: c.attribute, polarity: c.polarity, ventures: c.ventures,
        evidence_n: c.evidence_n, rests_on: await restsOn(db, c.evidence_ids, judged) }),
    ], { write: true })
  }
  result.proposed = 0
  for (const c of chosen) {
    const assertion = c.krish ? `${c.statement} (In his words: "${c.krish}")` : c.statement
    const rests_on = await restsOn(db, c.evidence_ids, judged)
    await db.query(
      `with p as (${INSERT_PROPOSAL})
       update public.taste_claims set status = 'proposed', proposal_id = (select id from p)
       where id = $9::uuid and status = 'candidate'`,
      [
        batch,
        assertion.slice(0, 1600),
        JSON.stringify({ key: `taste:${c.layer ?? c.lane}`, level: 'global', source: 'taste_ledger', claim_id: c.id, lane: c.lane, layer: c.layer,
          kind: c.kind, venture: c.venture }),
        JSON.stringify(c.evidence_ids.slice(0, 100)),
        Math.max(1, c.days),
        JSON.stringify(c.counterexample_ids.map(id => ({ evidence_id: id }))),
        JSON.stringify([{ flip_rule: c.flip_rule }]),
        JSON.stringify({ claim_id: c.id, statement: c.statement, means: c.means, rests_on }),
        c.id,
      ],
      { write: true },
    )
    result.proposed++
  }
  return result
}

/** A claim he rejected is retired, so it is never proposed again. Approved and
 *  reworded claims need nothing: the profile view reads the decision live. */
export async function syncDecisions(db: Db, write = true): Promise<{ retired: number }> {
  if (!write) {
    const [{ n }] = await db.query<{ n: number }>(
      `select count(*)::int as n from public.taste_claims c
       join public.mindmake_studio_learning_proposals p on p.id = c.proposal_id
       where p.status = 'rejected' and c.status = 'proposed'`,
    ) as [{ n: number }]
    return { retired: Number(n) }
  }
  const rows = await db.query<{ n: number }>(
    `with r as (
       update public.taste_claims c set status = 'retired'
       from public.mindmake_studio_learning_proposals p
       where p.id = c.proposal_id and p.status = 'rejected' and c.status = 'proposed'
       returning 1)
     select count(*)::int as n from r`,
    [],
    { write: true },
  )
  return { retired: Number(rows[0]?.n ?? 0) }
}

/** The proposals this engine filed, by status and time only (never the assertion, which carries his words). */
export const THROUGHPUT_SQL = `
  select status, created_at, decided_at from public.mindmake_studio_learning_proposals
  where scope->>'source' = 'taste_ledger'`

export interface ProposalRow { status: string; created_at: string | Date; decided_at: string | Date | null }

/** How the ceiling's proposals are moving, so the run ledger shows when they stall. Counts only. A figure with nothing
 *  to measure (no open proposal, no decision yet) is left out, never written as a 0. */
export function throughputOf(rows: ProposalRow[], now: Date): Record<string, number> {
  const days = (at: string | Date) => Math.floor((now.getTime() - new Date(at).getTime()) / 86_400_000)
  const open = rows.filter(r => r.status === 'proposed')
  const decided = rows.filter(r => r.status !== 'proposed' && r.decided_at)
  const out: Record<string, number> = { proposals_open: open.length }
  if (open.length) out.proposals_oldest_open_days = Math.max(...open.map(r => days(r.created_at)))
  if (decided.length) out.days_since_last_decision = Math.min(...decided.map(r => days(r.decided_at!)))
  return out
}

export async function readThroughput(db: Db, now: Date): Promise<Record<string, number>> {
  return throughputOf(await db.query<ProposalRow>(THROUGHPUT_SQL), now)
}
