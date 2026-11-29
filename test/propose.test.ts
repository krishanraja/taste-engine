import { describe, it, expect } from 'vitest'
import { ELIGIBLE_SQL, THROUGHPUT_SQL, mondayOf, throughputOf } from '../src/publish/propose.ts'

// The eligibility query runs against the real schema in test/pipeline.int.test.ts. These pin the two rules a review
// found missing, so they cannot quietly go again.
describe('which claims may be proposed', () => {
  const flat = ELIGIBLE_SQL.replace(/\s+/g, ' ')

  it('counts a day while any version of its entry stands, as support does, so only his Undo takes it away', () => {
    expect(flat).toContain(`e.attribution in ('krish_words', 'krish_action') and (to_jsonb(e) ->> 'reference_at') is null and exists (select 1 from public.taste_evidence s where s.source = e.source and s.source_ref = e.source_ref and s.withdrawn_at is null)) as days`)
    expect(flat).not.toMatch(/e\.withdrawn_at is null\) as days/)
  })

  it('carries his quote only while the row it quotes still stands', () => {
    expect(flat).toContain(`case when exists (select 1 from public.taste_evidence k where k.id = c.krish_source_id and k.withdrawn_at is null and (to_jsonb(k) ->> 'reference_at') is null) then c.krish end as krish`)
    expect(flat).not.toMatch(/c\.statement, c\.krish,/)
  })

  it('batches by the Monday of the week', () => {
    expect(mondayOf(new Date('2026-10-24T12:00:00Z'))).toBe('2026-10-19')
  })
})

describe('how the proposals are moving', () => {
  const now = new Date('2026-11-29T12:00:00Z')

  it('reads only the proposals this engine filed, and never their words', () => {
    const flat = THROUGHPUT_SQL.replace(/\s+/g, ' ')
    expect(flat).toContain(`scope->>'source' = 'taste_ledger'`)
    expect(flat).not.toMatch(/assertion|proposed_change|regression_cases/)
  })

  it('counts the open ones, the oldest in days, and the days since his last decision', () => {
    expect(throughputOf([
      { status: 'proposed', created_at: '2026-11-15T09:00:00Z', decided_at: null },
      { status: 'proposed', created_at: '2026-11-26T09:00:00Z', decided_at: null },
      { status: 'approved', created_at: '2026-11-01T09:00:00Z', decided_at: '2026-11-20T09:00:00Z' },
      { status: 'rejected', created_at: '2026-11-01T09:00:00Z', decided_at: '2026-11-24T09:00:00Z' },
    ], now)).toEqual({ proposals_open: 2, proposals_oldest_open_days: 14, days_since_last_decision: 5 })
  })

  it('leaves out a figure it has nothing to measure from, never writing it as a 0', () => {
    expect(throughputOf([], now)).toEqual({ proposals_open: 0 })
  })
})
