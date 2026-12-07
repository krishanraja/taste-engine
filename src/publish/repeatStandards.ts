import type { Db } from '../db.ts'
import type { Venture } from '../venture.ts'
import {
  addDays, CORRECTION_FILTER, CORRECTION_SOURCES, GATE_CLASSES, utcText,
  type GateClass, type GateMeasure, type RepeatReading, type SlugWeek,
} from './repeats.ts'

// A repeated correction (src/publish/repeats.ts) linked to the floor standards (src/rejection/), so content-engine's
// repeat gate can check each repeated slug before an asset reaches Krish. The link is traced, never guessed: a signal's
// evidence (taste_evidence, by source and source_ref) is the same report the Rejections job filed as a record
// (taste_rejections, by the same source and source_ref; src/rejection/arrivals.ts), and a standard's records are the
// ones it names (record_refs, "source:source_ref") or that carry the words it rests on (quote_ids), exactly as the floor
// file counts them (recordsOf in src/rejection/render.ts) and as the proposer does (src/rejection/propose.ts). Standards
// are read from content-engine's production_floor view, where every maker reads them.
//
// linked_by says how far the trace went: `evidence` when the repeat's own evidence produced a standard; else `layer`,
// the standards of the craft layer the slug names (its dimension, the part before the dot), a weaker link; else `none`.
// Only a standard Krish approved or reworded is linked at all: a draft is the engine's reading he has not seen, so it
// never gives a check (AGENTS.md rule 5: this engine never sets or stands in for a decision). Nothing here approves,
// rejects or rewords anything.
//
// One row per repeat goes to content-engine's taste_repeat_checks, on (venture, slug, week_start). Then the repeat
// gate's runs (repeat_gate_runs) of the reading's week are joined to each repeat and classed (GATE_CLASSES). Counts and
// slugs only leave this file: how_to_check is written to the private database, never logged (AGENTS.md rule 2).

export type LinkedBy = 'evidence' | 'layer' | 'none'

/** A standard as production_floor holds it, with the venture it was filed under. */
export interface FloorStandard {
  venture: Venture; standard_id: string; layer: string | null
  standing: 'approved' | 'reworded' | 'draft' | string; how_to_check: string | null
}

/** A standard the evidence of one slug produced, in one venture. */
export interface EvidenceLink extends FloorStandard { attribute: string }

/** One row of taste_repeat_checks. */
export interface RepeatCheck {
  venture: Venture; slug: string; week_start: string; evidence_count: number
  standard_ids: string[]; linked_by: LinkedBy; how_to_check: string | null
}

/** The standards the repeat's evidence produced: $1 the sources, $2 and $3 the week, $4 the repeated slugs. */
export const EVIDENCE_STANDARDS_SQL = `
  select distinct e.venture, s.attribute, f.id::text as standard_id, f.layer, f.standing, f.how_to_check
  from public.taste_signals s
  join public.taste_evidence e on e.id = s.evidence_id
  join public.taste_rejections r on r.source = e.source and r.source_ref = e.source_ref and r.venture = e.venture
  join public.production_floor f on f.venture = e.venture
    and ((r.source || ':' || r.source_ref) = any(f.record_refs) or r.quote_ids && f.quote_ids)
  where ${CORRECTION_FILTER}
    and s.attribute = any($4::text[])
    and (r.withdrawn_at is null or r.moved_to_engine_at is not null) and r.kind <> 'liked'`

/** The standards of the craft layers the repeated slugs name: $1 the ventures, $2 the layers. */
export const LAYER_STANDARDS_SQL = `
  select f.venture, f.id::text as standard_id, f.layer, f.standing, f.how_to_check
  from public.production_floor f
  where f.venture = any($1::text[]) and f.layer = any($2::text[])`

export const REPEAT_TABLES_SQL = `
  select to_regclass('public.taste_repeat_checks') is not null as checks, to_regclass('public.repeat_gate_runs') is not null as runs`

export const UPSERT_CHECKS_SQL = `
  with up as (
    insert into public.taste_repeat_checks (venture, slug, week_start, evidence_count, standard_ids, linked_by, how_to_check, computed_at)
    select venture, slug, week_start::date, evidence_count, array(select jsonb_array_elements_text(standard_ids)), linked_by, how_to_check, now()
    from jsonb_to_recordset($1::jsonb) as x(venture text, slug text, week_start text, evidence_count int, standard_ids jsonb,
                                            linked_by text, how_to_check text)
    on conflict (venture, slug, week_start) do update
      set evidence_count = excluded.evidence_count, standard_ids = excluded.standard_ids, linked_by = excluded.linked_by,
          how_to_check = excluded.how_to_check, computed_at = excluded.computed_at
    returning 1)
  select count(*)::int as n from up`

/** The gate's runs in the week for the repeated slugs: $1 and $2 the week, $3 the slugs. */
export const GATE_RUNS_SQL = `
  select venture, slug, mode, verdict, blocked, ${utcText('ran_at')} as ran_at
  from public.repeat_gate_runs
  where ran_at >= $1::date and ran_at < $2::date and slug = any($3::text[])`

/** The craft layer a slug names: its dimension (src/signal/vocab.ts slugOf). */
export const dimensionOf = (slug: string): string => slug.split('.')[0] ?? slug

const decided = (s: FloorStandard): boolean => s.standing === 'approved' || s.standing === 'reworded'

/** Each repeat's linked standards, by its evidence, else its layer, else none; only decided standards. Pure. */
export function linkRepeats(reading: RepeatReading, links: EvidenceLink[], standards: FloorStandard[]): RepeatCheck[] {
  return reading.repeats.map(x => {
    const traced = links.filter(l => l.venture === x.venture && l.attribute === x.attribute && decided(l))
    const layered = standards.filter(s => s.venture === x.venture && s.layer !== null && s.layer === dimensionOf(x.attribute) && decided(s))
    const [linkedBy, chosen]: [LinkedBy, FloorStandard[]] = traced.length ? ['evidence', traced] : layered.length ? ['layer', layered] : ['none', []]
    const byId = new Map(chosen.map(s => [s.standard_id, s]))
    const ids = [...byId.keys()].sort()
    const checks = [...new Set(ids.map(id => byId.get(id)!.how_to_check?.trim() ?? '').filter(Boolean))]
    return {
      venture: x.venture, slug: x.attribute, week_start: reading.week, evidence_count: x.evidence,
      standard_ids: ids, linked_by: linkedBy, how_to_check: checks.length ? checks.join('\n') : null,
    }
  })
}

/** One run of content-engine's repeat gate, as repeat_gate_runs holds it. */
export interface GateRun {
  venture: Venture; slug: string; mode: string; verdict: string; blocked: boolean
  /** UTC, to the millisecond, so it sorts against SlugWeek.lastAt. */
  ran_at: string
}

/**
 * What the gate did for one repeat before it: the runs of its venture and slug before its latest correction (all the
 * week's when that moment is not known). A block or fail is `caught`, else a flag is `flagged_shipped`, else a pass is
 * `passed_then_corrected`, else `no_check`; a run still pending has no verdict and counts as none. Pure.
 */
export function classifyRepeat(x: SlugWeek, runs: GateRun[]): GateClass {
  const before = runs.filter(r => r.venture === x.venture && r.slug === x.attribute && (!x.lastAt || r.ran_at < x.lastAt))
  if (before.some(r => r.blocked || r.verdict === 'fail')) return 'caught'
  if (before.some(r => r.verdict === 'flagged')) return 'flagged_shipped'
  if (before.some(r => r.verdict === 'pass')) return 'passed_then_corrected'
  return 'no_check'
}

/** Every repeat of the reading classed, and the counts by class. Pure. */
export function measureGate(reading: RepeatReading, runs: GateRun[]): GateMeasure {
  const counts = Object.fromEntries(GATE_CLASSES.map(c => [c, 0])) as Record<GateClass, number>
  const byKey: Record<string, GateClass> = {}
  for (const x of reading.repeats) {
    const c = classifyRepeat(x, runs)
    byKey[`${x.venture}:${x.attribute}`] = c
    counts[c]++
  }
  return { byKey, counts }
}

export interface RepeatChecksResult {
  checks: RepeatCheck[]
  /** The gate's measure, or null when its runs could not be read. */
  gate: GateMeasure | null
  counts: Record<string, number>
  /** Each names its stage `harness` (src/cli.ts problem_at), never a word of his. */
  problems: string[]
}

const MIGRATION = "apply content-engine's repeat checks migration"

/**
 * Link the week's repeats to the floor, write one row each to taste_repeat_checks (never on a dry run), and measure the
 * repeat gate. A table content-engine has not made yet is a problem on a real run, never a quiet pass; a dry run counts
 * it. A read that fails is a problem too, and the run goes on to send the reading.
 */
export async function recordRepeatChecks(db: Db, reading: RepeatReading, opts: { write: boolean }): Promise<RepeatChecksResult> {
  const problems: string[] = []
  const counts: Record<string, number> = {
    repeat_checks_written: 0, repeat_checks_linked_evidence: 0, repeat_checks_linked_layer: 0, repeat_checks_linked_none: 0,
  }
  let tables: { checks: boolean; runs: boolean }
  try {
    const [t] = await db.query<{ checks: boolean; runs: boolean }>(REPEAT_TABLES_SQL)
    tables = { checks: Boolean(t?.checks), runs: Boolean(t?.runs) }
  } catch (err) {
    return { checks: [], gate: null, counts, problems: [`harness: repeat check tables unread (${(err as Error).name})`] }
  }
  const missing = (table: string, key: string) => {
    if (opts.write) problems.push(`harness: ${table} is missing: ${MIGRATION}`)
    else counts[key] = 1
  }
  if (!tables.checks) missing('taste_repeat_checks', 'repeat_checks_table_missing')
  if (!tables.runs) missing('repeat_gate_runs', 'repeat_gate_runs_missing')

  const slugs = [...new Set(reading.repeats.map(x => x.attribute))]
  const next = addDays(reading.week, 7)
  let checks: RepeatCheck[] = []
  if (reading.repeats.length) {
    try {
      const links = await db.query<EvidenceLink>(EVIDENCE_STANDARDS_SQL, [[...CORRECTION_SOURCES], reading.week, next, slugs])
      const ventures = [...new Set(reading.repeats.map(x => x.venture))]
      const layers = [...new Set(slugs.map(dimensionOf))]
      const standards = await db.query<FloorStandard>(LAYER_STANDARDS_SQL, [ventures, layers])
      checks = linkRepeats(reading, links, standards)
    } catch (err) {
      problems.push(`harness: repeat checks unread (${(err as Error).name})`)
    }
  }
  for (const c of checks) counts[`repeat_checks_linked_${c.linked_by}`]!++

  if (opts.write && tables.checks && checks.length) {
    try {
      const [w] = await db.query<{ n: number }>(UPSERT_CHECKS_SQL, [JSON.stringify(checks)], { write: true })
      counts.repeat_checks_written = Number(w?.n ?? 0)
      if (counts.repeat_checks_written !== checks.length) problems.push(`harness: ${checks.length - counts.repeat_checks_written} repeat check(s) not written`)
    } catch (err) {
      problems.push(`harness: repeat checks not written (${(err as Error).name})`)
    }
  }

  let gate: GateMeasure | null = null
  if (tables.runs) {
    try {
      const runs = reading.repeats.length ? await db.query<GateRun>(GATE_RUNS_SQL, [reading.week, next, slugs]) : []
      gate = measureGate(reading, runs.map(r => ({ ...r, blocked: Boolean(r.blocked) })))
    } catch (err) {
      problems.push(`harness: repeat gate runs unread (${(err as Error).name})`)
    }
  }
  return { checks, gate, counts, problems }
}
