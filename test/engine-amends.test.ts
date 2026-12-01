import { describe, it, expect } from 'vitest'
import { AMEND_SQL, changedPaths, changedSpan, collectEngineAmends, fileAmendment, type AmendRow } from '../src/collect/engineAmends.ts'
import { classOfField, TARGETING_REASONS } from '../src/collect/reportSort.ts'
import type { Db } from '../src/db.ts'

// Synthetic rows only: invented engines' words, invented ids. Nothing here is anything Krish said or sent.
const action = (over: Record<string, unknown> = {}) => JSON.stringify({
  version: 2, channel: 'email', recipient_contact_id: '00000000-0000-0000-0000-00000000aaaa', subject: 'A short hello',
  body: 'Hello there, I think you would like this thing we made.', form: null, mailbox: null, ...over,
})
const row = (over: Partial<AmendRow> = {}): AmendRow => ({
  id: '00000000-0000-0000-0000-000000000001', engine_id: 'growth-mindmake', proposal_id: 'p-1', title: 'Say hello',
  wall: 'send', state: 'approved', exact_payload: action(), amended_payload: null, amended_amount_usd: null, amount_usd: null,
  amended_sha256: null, decided_reason_code: null, decided_reason_text: null, decided_at: '2026-11-30T10:00:00Z', ...over,
})
const SHA = 'a'.repeat(64)

describe('what changed in an engine\'s action', () => {
  it('names each changed field of a structured action, and plain words as text', () => {
    expect(changedPaths(action(), action({ body: 'Hi, this is better.' }))).toEqual(['body'])
    expect(changedPaths(action(), action({ recipient_contact_id: '00000000-0000-0000-0000-00000000bbbb', subject: 'Hi' }))).toEqual(['recipient_contact_id', 'subject'])
    expect(changedPaths(JSON.stringify({ taps: [{ label: 'a', text: 'one' }] }), JSON.stringify({ taps: [{ label: 'a', text: 'two' }] }))).toEqual(['taps[0].text'])
    expect(changedPaths('the plain words', 'the plainer words')).toEqual(['text'])
    expect(changedPaths(action(), action())).toEqual([])
  })

  it('sorts a field by its last key: words and design are taste, who it goes to is targeting, a date is neither', () => {
    expect(['body', 'taps[3].text', 'slots[0].words'].map(classOfField)).toEqual(['wording', 'wording', 'wording'])
    expect(classOfField('image')).toBe('design')
    expect(['recipient_contact_id', 'mailbox', 'form.url'].map(classOfField)).toEqual(['targeting', 'targeting', 'targeting'])
    expect(classOfField('slots[0].due_at')).toBe('other')
  })

  it('keeps only the changed span, with a few words either side', () => {
    const s = changedSpan('I think you would like this thing we made.', 'I think you would love this thing we made.', 8)
    expect(s.before).toContain('like')
    expect(s.after).toContain('love')
    expect(s.before.length).toBeLessThan(30)
  })
})

describe('his amended engine words', () => {
  it('passes: a change to the words is his action, never his words, in his engine\'s venture', () => {
    const f = fileAmendment(row({ amended_payload: action({ body: 'Hello there, you would like this.' }), amended_sha256: SHA }))
    expect(f.evidence).toMatchObject({ source: 'engine_amend', sourceRef: 'amend:00000000-0000-0000-0000-000000000001',
      attribution: 'krish_action', polarity: 'likes', lane: 'voice', venture: 'mindmake' })
    expect(f.evidence?.excerpt).toMatch(/He changed the engine's words before approving/)
    expect(f.incident).toBeNull()
    expect(f.skipped).toBeNull()
  })

  it('passes: a change to the design is production taste', () => {
    const f = fileAmendment(row({ engine_id: 'growth-makeyourmindup', exact_payload: JSON.stringify({ image: 'a' }), amended_payload: JSON.stringify({ image: 'b' }), amended_sha256: SHA }))
    expect(f.evidence).toMatchObject({ lane: 'production', layer: 'graphics', venture: 'publication' })
  })

  it('fails taste: a change of who it goes to is targeting, filed for the auditor with the field named and never its value', () => {
    const f = fileAmendment(row({ amended_payload: action({ recipient_contact_id: '00000000-0000-0000-0000-00000000bbbb' }), amended_sha256: SHA }))
    expect(f.evidence).toBeNull()
    expect(f.incident).toMatchObject({ client_ref: 'engine-proposal:00000000-0000-0000-0000-000000000001', stage: 'session', his_words: null })
    expect(f.incident?.meta.targeting_fields).toEqual(['recipient_contact_id'])
    expect(JSON.stringify(f.incident)).not.toContain('00000000bbbb')
  })

  it('fails taste: a No for the wrong person goes to the auditor, with his typed reason as his words', () => {
    expect(TARGETING_REASONS).toContain('wrong_person')
    const f = fileAmendment(row({ state: 'declined', decided_reason_code: 'wrong_person', decided_reason_text: 'not the one I meant' }))
    expect(f.evidence).toBeNull()
    expect(f.incident?.his_words).toBe('not the one I meant')
    expect(f.incident?.meta.reason_code).toBe('wrong_person')
  })

  it('fails taste: a reason he typed about how the engine behaved is a problem for the auditor', () => {
    const f = fileAmendment(row({ state: 'declined', decided_reason_code: 'other', decided_reason_text: 'the pipeline keeps timing out' }))
    expect(f.incident?.meta.reason_class).toBe('not_taste')
  })

  it('files nothing for a change to the amount alone, a date alone, or a plain No', () => {
    expect(fileAmendment(row({ exact_payload: null, amended_payload: null, amended_sha256: SHA, amended_amount_usd: 5 })).skipped).toBe('amount_only')
    expect(fileAmendment(row({ amended_payload: action(), amended_sha256: SHA, amended_amount_usd: 5 })).skipped).toBe('amount_only')
    const dated = (d: string) => JSON.stringify({ slots: [{ due_at: d, words: 'same words' }] })
    expect(fileAmendment(row({ exact_payload: dated('2026-12-01'), amended_payload: dated('2026-12-02'), amended_sha256: SHA })).skipped).toBe('other_fields')
    expect(fileAmendment(row({ state: 'declined', decided_reason_code: 'not_now' }))).toMatchObject({ evidence: null, incident: null, skipped: 'no_change' })
  })

  it('holds an amendment by a specialist or an engine with no venture: never filed under a guess', () => {
    const f = fileAmendment(row({ engine_id: 'strategist', amended_payload: action({ body: 'Changed words.' }), amended_sha256: SHA }))
    expect(f).toMatchObject({ evidence: null, skipped: 'no_venture', venture: null })
  })

  it('both halves: new words to a new person is taste and an incident', () => {
    const f = fileAmendment(row({ amended_payload: action({ body: 'New words.', recipient_contact_id: '00000000-0000-0000-0000-00000000cccc' }), amended_sha256: SHA }))
    expect(f.evidence?.meta.targeting_also).toBe(true)
    expect(f.incident?.meta.targeting_fields).toEqual(['recipient_contact_id'])
  })
})

describe('reading the proposals', () => {
  it('reads only decided proposals he amended or answered with a reason', () => {
    const flat = AMEND_SQL.replace(/\s+/g, ' ')
    expect(flat).toContain('from public.growth_engine_proposals')
    expect(flat).toContain('decided_at is not null and (amended_sha256 is not null or decided_reason_code is not null)')
  })

  it('reads nothing, and says so, before Control Center\'s amendment columns exist', async () => {
    const db = { query: async () => [{ n: 2 }], close: async () => {} } as unknown as Db
    expect((await collectEngineAmends(db)).result.missing).toBe(true)
  })

  it('counts what each row became', async () => {
    const rows = [
      row({ amended_payload: action({ body: 'Mine.' }), amended_sha256: SHA }),
      row({ id: '00000000-0000-0000-0000-000000000002', state: 'declined', decided_reason_code: 'wrong_audience' }),
      row({ id: '00000000-0000-0000-0000-000000000003', amended_payload: action(), amended_sha256: SHA, amended_amount_usd: 3 }),
    ]
    let call = 0
    const db = { query: async () => (call++ === 0 ? [{ n: 4 }] : rows), close: async () => {} } as unknown as Db
    const { result } = await collectEngineAmends(db)
    expect(result).toMatchObject({ read: 3, wording: 1, incidents: 1, amountOnly: 1, missing: false })
  })
})
