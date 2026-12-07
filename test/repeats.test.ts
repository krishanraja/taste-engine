import { describe, it, expect } from 'vitest'
import { readRepeats, repeatedCorrections, repeatCounts, mondayOf, REPEATS_SQL, CORRECTION_SOURCES, owningSkill, repeatEnvelopes, readingMarker, sendRepeats, DISPATCH_MAX, type SlugWeek } from '../src/publish/repeats.ts'
import { githubApi, type GitHubApi } from '../src/publish/harness.ts'
import type { Db } from '../src/db.ts'
import { classifyRepeat, measureGate, GATE_RUNS_SQL, type GateRun } from '../src/publish/repeatStandards.ts'

// Synthetic rows only: slugs from the public vocabulary, no words of his.
const W = '2026-11-02'
const rows: SlugWeek[] = [
  { venture: 'publication', attribute: 'opening.plain_declarative', week: W, evidence: 3, lane: 'voice', kind: 'form' },
  { venture: 'publication', attribute: 'tone.no_hype', week: W, evidence: 1 },
  { venture: 'heartside', attribute: 'production.polished_finish', week: W, evidence: 2, lane: 'production', kind: 'form' },
  { venture: 'publication', attribute: 'close.one_ask', week: '2026-10-26', evidence: 5 },
]

describe('readRepeats', () => {
  it('counts a slug given twice in a week once, and a slug given once not at all', () => {
    const r = readRepeats(rows, W)
    expect(r.total).toBe(2)
    expect(r.slugs).toEqual(['publication:opening.plain_declarative=3', 'heartside:production.polished_finish=2'])
  })
  it('keeps each venture apart: the same slug in two ventures is two repeats, each under its own venture', () => {
    expect(readRepeats(rows, W).byVenture).toEqual({ publication: 1, heartside: 1 })
    const both = [...rows, { venture: 'heartside', attribute: 'opening.plain_declarative', week: W, evidence: 2 }]
    expect(readRepeats(both, W).byVenture).toEqual({ publication: 1, heartside: 2 })
  })
  it('reads only the week asked for', () => {
    expect(readRepeats(rows, '2026-10-26')).toMatchObject({ total: 1, byVenture: { publication: 1 } })
    expect(readRepeats(rows, '2026-11-09')).toMatchObject({ total: 0, byVenture: {}, slugs: [] })
  })
})

describe('the query', () => {
  it('counts only his own dislikes of machine work, never subject or unnamed slugs, never withdrawn evidence', () => {
    expect(REPEATS_SQL).toContain(`s.origin = 'krish'`)
    expect(REPEATS_SQL).toContain(`s.polarity = 'dislikes'`)
    expect(REPEATS_SQL).toContain(`s.kind <> 'subject'`)
    expect(REPEATS_SQL).toContain(`not like '%.other'`)
    expect(REPEATS_SQL).toContain('e.withdrawn_at is null')
    expect(REPEATS_SQL).toContain('count(distinct e.id)')
    expect(CORRECTION_SOURCES).not.toContain('inspiration_page')
  })
  it('reads the last whole week, Monday to Monday, never the week still running', async () => {
    let params: unknown[] = []
    const db = { query: async (_sql: string, p: unknown[]) => { params = p; return [{ ...rows[0]!, evidence: '3' }] }, close: async () => {} } as unknown as Db
    const r = await repeatedCorrections(db, new Date('2026-11-13T10:00:00Z'))
    expect(params.slice(1)).toEqual(['2026-11-02', '2026-11-09'])
    expect(r).toMatchObject({ week: '2026-11-02', total: 1 })
  })
})

describe('mondayOf and repeatCounts', () => {
  it('finds the Monday of a Sunday and of a Monday', () => {
    expect(mondayOf(new Date('2026-11-15T23:00:00Z'))).toBe('2026-11-09')
    expect(mondayOf(new Date('2026-11-09T00:00:00Z'))).toBe('2026-11-09')
  })
  it('flattens to run counts with no text but slugs', () => {
    expect(repeatCounts(readRepeats(rows, W))).toEqual({
      repeated_corrections_week: W, repeated_corrections: 2, repeated_corrections_publication: 1, repeated_corrections_heartside: 1,
      repeated_correction_slugs: 'publication:opening.plain_declarative=3, heartside:production.polished_finish=2',
    })
    expect(repeatCounts(readRepeats([], W))).toEqual({ repeated_corrections_week: W, repeated_corrections: 0 })
  })
})

describe('the envelopes for the harness ledger', () => {
  it('names the skill that reads each lane, and workflow corrections go to krish-principles', () => {
    expect(owningSkill('voice', 'form')).toBe('krish-voice')
    expect(owningSkill('strategy', 'form')).toBe('krish-voice')
    expect(owningSkill('production', 'form')).toBe('krish-design')
    expect(owningSkill('visibility', 'form')).toBe('krish-design')
    expect(owningSkill('voice', 'workflow')).toBe('krish-principles')
    expect(owningSkill(null, null)).toBe('krish-voice')
  })
  it('sends one envelope per repeat, with a fixed id, in the shape ai-harness intake accepts', () => {
    const env = repeatEnvelopes(readRepeats(rows, W))
    expect(env).toHaveLength(3)
    expect(env[1]).toEqual({
      event_id: 'taste-ledger:2026-11-02:heartside:production.polished_finish', occurred_at: '2026-11-02T00:00:00Z',
      surface: 'github-actions', kind: 'explicit_correction',
      summary: 'Krish gave the same correction (production.polished_finish) in 2 pieces of evidence in the week of 2026-11-02 (venture heartside), counted by the taste ledger.',
      evidence_ref: 'inspirationhouse:taste_signals:2026-11-02:heartside:production.polished_finish',
      related_skill_or_rule: 'krish-design', outcome: 'corrected', severity: 'medium', confidence: 'high',
    })
    expect(repeatEnvelopes(readRepeats(rows, W))).toEqual(env)
    for (const e of env) {
      expect(e.event_id).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/)
      expect(e.summary.length).toBeGreaterThanOrEqual(12)
      expect(e.summary.length).toBeLessThanOrEqual(800)
      expect(e.evidence_ref.length).toBeLessThanOrEqual(300)
    }
  })
  it('always ends with the week\'s reading marker, carrying the total, also when the week has no repeat', () => {
    const env = repeatEnvelopes(readRepeats(rows, W))
    expect(env[env.length - 1]).toEqual(readingMarker(readRepeats(rows, W)))
    expect(env[env.length - 1]).toMatchObject({ event_id: 'taste-ledger:2026-11-02:reading', kind: 'successful_pattern', outcome: 'succeeded', evidence_ref: 'inspirationhouse:taste_signals:2026-11-02:reading:2' })
    const none = repeatEnvelopes(readRepeats([], W))
    expect(none).toEqual([readingMarker(readRepeats([], W))])
    expect(none[0]!.evidence_ref).toBe('inspirationhouse:taste_signals:2026-11-02:reading:0')
    expect(none[0]!.event_id).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/)
  })
  it('dispatches in batches of at most the intake cap, and refuses a client that cannot dispatch', async () => {
    const sent: unknown[][] = []
    const gh = { dispatch: async (t: string, p: { events: unknown[] }) => { expect(t).toBe('harness-observations'); sent.push(p.events) } } as unknown as GitHubApi
    const many = Array.from({ length: DISPATCH_MAX + 5 }, (_, i) => ({ ...repeatEnvelopes(readRepeats(rows, W))[0]!, event_id: `taste-ledger:x:${i}:abcdefghijk` }))
    await sendRepeats(gh, many)
    expect(sent.map(b => b.length)).toEqual([DISPATCH_MAX, 5])
    await expect(sendRepeats({} as GitHubApi, many)).rejects.toThrow('cannot dispatch')
  })
  it('fails when GitHub refuses the dispatch, a 404 included', async () => {
    const fetcher = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    await expect(githubApi('o/r', 't', fetcher).dispatch!('harness-observations', { events: [] })).rejects.toThrow('HTTP 404')
    const ok = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch
    await expect(githubApi('o/r', 't', ok).dispatch!('harness-observations', { events: [] })).resolves.toBeUndefined()
  })
})

describe('what the repeat gate did before each repeat', () => {
  // Synthetic runs: one repeat per class, its latest correction at noon on the Wednesday.
  const at = '2026-11-04T12:00:00.000Z'
  const week: SlugWeek[] = ['a.one', 'b.two', 'c.three', 'd.four'].map(attribute => ({ venture: 'publication', attribute, week: W, evidence: 2, lastAt: at }))
  const reading = readRepeats(week, W)
  const run = (slug: string, verdict: string, ran_at: string, blocked = false): GateRun =>
    ({ venture: 'publication', slug, mode: verdict === 'flagged' ? 'flag' : 'deterministic', verdict, blocked, ran_at })
  const runs: GateRun[] = [
    run('a.one', 'fail', '2026-11-03T09:00:00.000Z', true),
    run('a.one', 'pass', '2026-11-03T10:00:00.000Z'),
    run('b.two', 'flagged', '2026-11-04T11:59:59.999Z'),
    run('c.three', 'pass', '2026-11-02T00:00:00.000Z'),
    // After the repeat, or another venture's, or still pending: none of these had their chance.
    run('d.four', 'fail', '2026-11-04T12:00:00.000Z', true),
    { ...run('d.four', 'pass', '2026-11-03T00:00:00.000Z'), venture: 'heartside' },
    run('d.four', 'pending', '2026-11-03T00:00:00.000Z'),
  ]
  it('classes each repeat: caught, flagged and shipped, passed then corrected, or no check', () => {
    expect(reading.repeats.map(x => classifyRepeat(x, runs))).toEqual(['caught', 'flagged_shipped', 'passed_then_corrected', 'no_check'])
    expect(classifyRepeat({ ...week[0]!, lastAt: null }, [run('a.one', 'pass', '2026-11-08T23:00:00.000Z')])).toBe('passed_then_corrected')
  })
  it('counts the classes into the run counts and names each in its envelope, leaving the marker and the number as they were', () => {
    const gate = measureGate(reading, runs)
    expect(gate.counts).toEqual({ caught: 1, flagged_shipped: 1, passed_then_corrected: 1, no_check: 1 })
    expect(repeatCounts(reading, gate)).toEqual({ ...repeatCounts(reading), repeat_gate_caught: 1, repeat_gate_flagged_shipped: 1,
      repeat_gate_passed_then_corrected: 1, repeat_gate_no_check: 1 })
    const env = repeatEnvelopes(reading, gate)
    const plain = repeatEnvelopes(reading)
    expect(env[2]!.summary).toBe(`${plain[2]!.summary} Repeat gate before it: passed_then_corrected.`)
    expect(env.map(e => e.event_id)).toEqual(plain.map(e => e.event_id))
    expect(env[env.length - 1]).toEqual(readingMarker(reading))
    expect(repeatCounts(reading).repeated_corrections).toBe(4)
  })
  it('reads when the latest correction came, and nothing else new, in the reading query', () => {
    expect(REPEATS_SQL).toContain(`max(e.occurred_at) at time zone 'UTC'`)
    expect(GATE_RUNS_SQL).toContain('from public.repeat_gate_runs')
  })
})
