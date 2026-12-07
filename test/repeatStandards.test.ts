import { describe, it, expect } from 'vitest'
import {
  linkRepeats, dimensionOf, EVIDENCE_STANDARDS_SQL, LAYER_STANDARDS_SQL,
  type EvidenceLink, type FloorStandard,
} from '../src/publish/repeatStandards.ts'
import { readRepeats, type SlugWeek } from '../src/publish/repeats.ts'

// Synthetic rows only: slugs from the public vocabulary, made-up ids and checks, no words of his.
const W = '2026-11-02'
const rows: SlugWeek[] = [
  { venture: 'publication', attribute: 'opening.plain_declarative', week: W, evidence: 3 },
  { venture: 'publication', attribute: 'editing.tight_cuts', week: W, evidence: 2 },
  { venture: 'heartside', attribute: 'workflow.ask_first', week: W, evidence: 2 },
]
const reading = readRepeats(rows, W)

const std = (id: string, over: Partial<FloorStandard> = {}): FloorStandard =>
  ({ venture: 'publication', standard_id: id, layer: 'opening', standing: 'approved', how_to_check: `synthetic check ${id}`, ...over })
const of = (checks: Array<{ slug: string }>, slug: string) => checks.find(c => c.slug === slug)
const link = (attribute: string, s: FloorStandard): EvidenceLink => ({ ...s, attribute })

describe('linkRepeats', () => {
  it('links a repeat to the standards its own evidence produced, sorted, with their checks', () => {
    const checks = linkRepeats(reading, [
      link('opening.plain_declarative', std('s-b')),
      link('opening.plain_declarative', std('s-a', { standing: 'reworded', layer: 'tone' })),
      link('opening.plain_declarative', std('s-a', { standing: 'reworded', layer: 'tone' })),
    ], [std('s-layer')])
    expect(checks[0]).toEqual({
      venture: 'publication', slug: 'opening.plain_declarative', week_start: W, evidence_count: 3,
      standard_ids: ['s-a', 's-b'], linked_by: 'evidence', how_to_check: 'synthetic check s-a\nsynthetic check s-b',
    })
  })
  it('falls back to the standards of the layer the slug names when its evidence produced none', () => {
    const checks = linkRepeats(reading, [], [std('s-edit', { layer: 'editing' }), std('s-open'), std('s-other-venture', { layer: 'editing', venture: 'heartside' })])
    expect(of(checks, 'editing.tight_cuts')).toMatchObject({ slug: 'editing.tight_cuts', standard_ids: ['s-edit'], linked_by: 'layer', how_to_check: 'synthetic check s-edit' })
  })
  it('links nothing when neither its evidence nor its layer holds a standard, and never another venture\'s', () => {
    const checks = linkRepeats(reading, [link('workflow.ask_first', std('s-pub'))], [std('s-w', { layer: 'workflow' })])
    expect(of(checks, 'workflow.ask_first')).toEqual({
      venture: 'heartside', slug: 'workflow.ask_first', week_start: W, evidence_count: 2,
      standard_ids: [], linked_by: 'none', how_to_check: null,
    })
  })
  it('never links a draft: no id, no check, and a draft alone falls through to the layer, then none', () => {
    const draft = std('s-draft', { standing: 'draft' })
    const checks = linkRepeats(reading,
      [link('opening.plain_declarative', draft), link('opening.plain_declarative', std('s-ok'))],
      [std('s-edit-draft', { layer: 'editing', standing: 'draft' })])
    expect(checks[0]).toMatchObject({ standard_ids: ['s-ok'], linked_by: 'evidence', how_to_check: 'synthetic check s-ok' })
    expect(of(checks, 'editing.tight_cuts')).toMatchObject({ standard_ids: [], linked_by: 'none', how_to_check: null })
    const onlyDraft = linkRepeats(reading, [link('opening.plain_declarative', draft)], [std('s-open')])
    expect(onlyDraft[0]).toMatchObject({ standard_ids: ['s-open'], linked_by: 'layer' })
  })
  it('reads a slug\'s layer from its dimension', () => {
    expect(dimensionOf('graphics.no_clipart')).toBe('graphics')
  })
})

describe('the queries', () => {
  it('trace evidence to records by source and ref, and records to standards by their refs or words, as the floor does', () => {
    expect(EVIDENCE_STANDARDS_SQL).toContain('r.source = e.source and r.source_ref = e.source_ref and r.venture = e.venture')
    expect(EVIDENCE_STANDARDS_SQL).toContain(`(r.source || ':' || r.source_ref) = any(f.record_refs) or r.quote_ids && f.quote_ids`)
    expect(EVIDENCE_STANDARDS_SQL).toContain('public.production_floor')
    expect(EVIDENCE_STANDARDS_SQL).toContain(`s.origin = 'krish'`)
    expect(EVIDENCE_STANDARDS_SQL).toContain("r.kind <> 'liked'")
    expect(LAYER_STANDARDS_SQL).toContain('f.layer = any($2::text[])')
  })
})
