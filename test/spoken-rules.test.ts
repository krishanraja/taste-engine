import { describe, it, expect } from 'vitest'
import { SPOKEN_SQL, collectSpokenRules, sourceAccepted, spokenEvidence, type SpokenRow } from '../src/collect/spokenRules.ts'
import { normalise, FULL_TEXT } from '../src/evidence.ts'
import type { Db } from '../src/db.ts'

// Synthetic rows only; nothing here is anything Krish said.
const row = (over: Partial<SpokenRow> = {}): SpokenRow => ({
  id: '00000000-0000-0000-0000-000000000001', assertion: 'He changes "word a" in 2 pieces to word b.', decision_note: null,
  status: 'approved', decided_at: '2026-11-20T09:00:00Z', key: 'spoken:swap:word a', ...over,
})

describe('his read-aloud rules as voice evidence', () => {
  it('reads only the spoken rules he kept or reworded himself', () => {
    const flat = SPOKEN_SQL.replace(/\s+/g, ' ')
    expect(flat).toContain(`scope->>'key' like 'spoken:%'`)
    expect(flat).toContain(`status in ('approved', 'corrected')`)
    expect(flat).toContain(`decided_by = 'Krish'`)
    expect(flat).not.toContain('rejected')
  })

  it('counts a rule he kept as worded as his action, with the engine wording only as the recorded reason', () => {
    const e = spokenEvidence(row())
    expect(e).toMatchObject({ source: 'spoken_rules', sourceRef: 'spoken:00000000-0000-0000-0000-000000000001',
      attribution: 'krish_action', polarity: 'likes', lane: 'voice', venture: 'publication' })
    expect(e.excerpt).toBe(row().assertion)
  })

  it('counts his rewording as his words, kept whole', () => {
    const note = `say it plainly ${'and keep it short '.repeat(30)}`.trim()
    const e = normalise(spokenEvidence(row({ status: 'corrected', decision_note: note })))
    expect(e.attribution).toBe('krish_words')
    expect(e.meta[FULL_TEXT]).toBe(note)
    expect(e.meta.reworded).toBe(true)
  })

  it('never takes an engine wording as his words when he corrected without a note', () => {
    expect(spokenEvidence(row({ status: 'corrected', decision_note: null })).attribution).toBe('krish_action')
  })

  it('maps every row it reads', async () => {
    const db: Db = { query: async <T,>() => [row(), row({ id: '00000000-0000-0000-0000-000000000002' })] as T[], close: async () => {} }
    expect((await collectSpokenRules(db)).map(e => e.sourceRef)).toEqual(['spoken:00000000-0000-0000-0000-000000000001', 'spoken:00000000-0000-0000-0000-000000000002'])
  })
})

describe('whether the ledger accepts the source yet', () => {
  const dbWith = (defs: string[]): Db => ({ query: async <T,>() => defs.map(def => ({ def })) as T[], close: async () => {} })

  it('waits for content-engine to list the source', async () => {
    expect(await sourceAccepted(dbWith([`CHECK ((source = ANY (ARRAY['learnings_json'::text, 'session_report'::text])))`]), 'spoken_rules')).toBe(false)
    expect(await sourceAccepted(dbWith([`CHECK ((source = ANY (ARRAY['session_report'::text, 'spoken_rules'::text])))`]), 'spoken_rules')).toBe(true)
  })

  it('accepts any source where there is no list', async () => {
    expect(await sourceAccepted(dbWith([]), 'spoken_rules')).toBe(true)
  })
})
