import type { Db } from '../db.ts'
import type { Evidence, Lane } from '../evidence.ts'
import { clip } from '../evidence.ts'
import { ventureOf, type Venture } from '../venture.ts'
import { AMEND_SORT_REV, classOfField, classOfReport, proposalIncidentRef, TARGETING_REASONS, type AmendClass } from './reportSort.ts'
import type { IncidentInsert } from './sessionReports.ts'

/**
 * Krish's amended engine words (Krish, 2026-12-01: "Why don't you take care of it all here?"; the session moves plan,
 * PR 8). On his one list in Control Center he may change a growth engine's words before he approves them ("Change it
 * first", then "Approve my version": control-center ADR-038, growth_engine_proposals.amended_payload, amended_sha256).
 * What he changed is his action on the engine's words, read here from the Mindmaker OS database, read only.
 *
 * Only taste stays (AGENTS.md rules 4 and 11):
 * - A change to the wording or the design of the action (its subject, body, words, a tap's text, an image) is filed as
 *   `krish_action` evidence, source `engine_amend`: his edit counts toward a claim, and is never his words, because the
 *   text around his edit is still the engine's. The changed span is kept, before and after, as the recorded reason.
 * - A change to who it goes to (the recipient, the mailbox, the channel, the page) is the engine's targeting, never his
 *   taste: it goes to the auditor as an engine incident (content-engine's engine_incidents), with the fields named and
 *   never their values.
 * - His No with a targeting reason ("wrong person", "wrong audience") goes to the auditor too, and so does a reason he
 *   typed that the session-report sort reads as a problem (./reportSort.ts classOfReport): a defect never enters taste.
 * - A change only to the amount, a date or a slot is neither, and is counted and filed as nothing.
 *
 * A row's venture comes from src/venture.ts by its engine (ENGINE_VENTURE), never a guess (rule 10). A specialist's
 * proposal, or an engine not listed, is held and counted, never filed. Logs hold counts only (rule 2).
 */

/** The source these rows are written under. content-engine's taste_evidence_source_check must list it first. */
export const AMEND_SOURCE = 'engine_amend' as const

export const AMEND_SQL = `
  select id::text, engine_id, proposal_id, title, wall, state, proposal->>'exact_payload' as exact_payload,
         amended_payload, amended_amount_usd, amount_usd, amended_sha256,
         decided_reason_code, decided_reason_text, decided_at::text as decided_at
  from public.growth_engine_proposals
  where decided_at is not null and (amended_sha256 is not null or decided_reason_code is not null)
  order by decided_at desc
  limit 1000`

export interface AmendRow {
  id: string
  engine_id: string
  proposal_id: string
  title: string | null
  wall: string | null
  state: string
  exact_payload: string | null
  amended_payload: string | null
  amended_amount_usd: number | string | null
  amount_usd: number | string | null
  amended_sha256: string | null
  decided_reason_code: string | null
  decided_reason_text: string | null
  decided_at: string
}

/** What changed between the engine's words and his, as dotted paths into the action, or `text` for plain words. Pure. */
export function changedPaths(before: string | null, after: string | null): string[] {
  if ((before ?? '') === (after ?? '')) return []
  const parse = (s: string | null): unknown => { try { return s === null ? null : JSON.parse(s) } catch { return undefined } }
  const a = parse(before), b = parse(after)
  const structured = (v: unknown) => v !== null && typeof v === 'object'
  if (!structured(a) || !structured(b)) return ['text']
  const out: string[] = []
  const walk = (x: unknown, y: unknown, path: string) => {
    if (JSON.stringify(x) === JSON.stringify(y)) return
    if (structured(x) && structured(y) && Array.isArray(x) === Array.isArray(y)) {
      const keys = Array.isArray(x) ? [...Array(Math.max((x as unknown[]).length, (y as unknown[]).length)).keys()].map(String)
        : [...new Set([...Object.keys(x as object), ...Object.keys(y as object)])]
      for (const k of keys) {
        const sub = Array.isArray(x) ? `${path}[${k}]` : path ? `${path}.${k}` : k
        walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], sub)
      }
      return
    }
    out.push(path || 'text')
  }
  walk(a, b, '')
  return out
}

/** The changed span of two texts: what is left once their common start and end are cut, a few words either side. Pure. */
export function changedSpan(before: string, after: string, context = 24): { before: string; after: string } {
  let i = 0
  while (i < before.length && i < after.length && before[i] === after[i]) i++
  let j = 0
  while (j < before.length - i && j < after.length - i && before[before.length - 1 - j] === after[after.length - 1 - j]) j++
  const from = Math.max(0, i - context)
  return { before: before.slice(from, before.length - j + context).trim(), after: after.slice(from, after.length - j + context).trim() }
}

/** The text at one path of an action, or the plain words. Pure. */
function textAt(payload: string | null, path: string): string {
  if (path === 'text') return payload ?? ''
  let v: unknown
  try { v = JSON.parse(payload ?? 'null') } catch { return '' }
  for (const part of path.replace(/\[(\d+)\]/g, '.$1').split('.')) v = v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[part] : undefined
  return typeof v === 'string' ? v : v === undefined || v === null ? '' : JSON.stringify(v)
}

export interface AmendFiling {
  id: string
  venture: Venture | null
  /** Each changed field's class; empty for a No that changed nothing. */
  classes: AmendClass[]
  evidence: Evidence | null
  incident: IncidentInsert | null
  /** Why it became neither: an amount or date alone, a plain No, or no venture. */
  skipped: 'amount_only' | 'other_fields' | 'no_change' | 'no_venture' | null
}

/** What one decided proposal becomes. Pure: the same row always files the same way. */
export function fileAmendment(r: AmendRow): AmendFiling {
  const venture = ventureOf(AMEND_SOURCE, { engine: r.engine_id })
  // An amendment of the amount alone keeps the engine's words (or none), so its paths are empty.
  const amended = r.amended_sha256 !== null
  const paths = amended ? changedPaths(r.exact_payload, r.amended_payload) : []
  const classes = paths.map(classOfField)
  const taste = paths.filter(p => ['wording', 'design'].includes(classOfField(p)))
  const targeting = paths.filter(p => classOfField(p) === 'targeting')

  // The auditor's half: targeting he changed, a targeting No, or a reason he typed that reads as a problem.
  const reasonTargeting = r.decided_reason_code !== null && TARGETING_REASONS.includes(r.decided_reason_code)
  const reasonText = r.decided_reason_text?.trim() || null
  const reasonClass = reasonText ? classOfReport(reasonText) : null
  const reasonProblem = reasonClass === 'not_taste' || reasonClass === 'mixed'
  const incident: IncidentInsert | null = targeting.length || reasonTargeting || reasonProblem ? {
    client_ref: proposalIncidentRef(r.id),
    at: new Date(r.decided_at).toISOString(),
    stage: 'session',
    his_words: reasonText ? clip(reasonText, 2000) : null,
    session_ref: `growth_engine_proposals:${r.engine_id}:${r.proposal_id}`.slice(0, 300),
    meta: {
      moved_from: 'growth_engine_proposals', proposal_row: r.id, engine_id: r.engine_id, venture,
      reason_code: r.decided_reason_code, targeting_fields: targeting, reason_class: reasonClass, rev: AMEND_SORT_REV,
    },
  } : null

  if (!taste.length) {
    const skipped = amended && paths.length === 0 ? 'amount_only' : amended ? (targeting.length ? null : 'other_fields') : (incident ? null : 'no_change')
    return { id: r.id, venture, classes, evidence: null, incident, skipped }
  }
  if (!venture) return { id: r.id, venture, classes, evidence: null, incident, skipped: 'no_venture' }

  const spans = taste.map(p => ({ path: p, ...changedSpan(textAt(r.exact_payload, p), textAt(r.amended_payload, p)) }))
  const first = spans[0]!
  const design = taste.some(p => classOfField(p) === 'design')
  const lane: Lane = design && !taste.some(p => classOfField(p) === 'wording') ? 'production' : 'voice'
  const evidence: Evidence = {
    source: AMEND_SOURCE,
    sourceRef: `amend:${r.id}`,
    occurredAt: new Date(r.decided_at).toISOString(),
    // His edit, never his words: the text around it is still the engine's (rule 3).
    attribution: 'krish_action',
    polarity: 'likes',
    lane,
    layer: design && lane === 'production' ? 'graphics' : 'tone',
    title: r.title,
    excerpt: `He changed the engine's words before approving: "${first.before}" became "${first.after}"`,
    meta: {
      proposal_row: r.id, engine_id: r.engine_id, proposal_id: r.proposal_id, wall: r.wall, state: r.state,
      changed: spans.map(s => ({ path: s.path, before: clip(s.before, 400), after: clip(s.after, 400) })),
      targeting_also: targeting.length > 0, rev: AMEND_SORT_REV,
    },
    venture,
  }
  return { id: r.id, venture, classes, evidence, incident, skipped: null }
}

export interface AmendResult {
  read: number
  wording: number
  design: number
  incidents: number
  amountOnly: number
  otherFields: number
  /** Amendments of wording or design whose engine has no venture in src/venture.ts: held, never filed. */
  unassigned: number
  /** Control Center's amendment columns are not there: nothing is read. */
  missing: boolean
}

/** Reads every decided proposal he amended or answered with a reason. Pure counts beside the filings. */
export async function collectEngineAmends(db: Db): Promise<{ filed: AmendFiling[]; result: AmendResult }> {
  const result: AmendResult = { read: 0, wording: 0, design: 0, incidents: 0, amountOnly: 0, otherFields: 0, unassigned: 0, missing: false }
  const [cols] = await db.query<{ n: number }>(
    `select count(*)::int as n from information_schema.columns
     where table_schema = 'public' and table_name = 'growth_engine_proposals'
       and column_name in ('amended_payload', 'amended_sha256', 'decided_reason_code', 'decided_reason_text')`,
  )
  if (Number(cols?.n ?? 0) < 4) return { filed: [], result: { ...result, missing: true } }
  const filed = (await db.query<AmendRow>(AMEND_SQL)).map(fileAmendment)
  result.read = filed.length
  for (const f of filed) {
    if (f.evidence?.lane === 'voice') result.wording++
    if (f.evidence?.lane === 'production') result.design++
    if (f.incident) result.incidents++
    if (f.skipped === 'amount_only') result.amountOnly++
    if (f.skipped === 'other_fields') result.otherFields++
    if (f.skipped === 'no_venture') result.unassigned++
  }
  return { filed, result }
}
