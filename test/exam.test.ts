import { describe, expect, it } from 'vitest'
import type { Db } from '../src/db.ts'
import type { Llm } from '../src/llm.ts'
import {
  EXAM_BAR, EXAM_SHARE, EXAM_SIZE, examCounts, examSetHash, renderExamItem, scoreExam, type ApprovedRule, type ExamItem,
} from '../src/exam/exam.ts'

// The exam's own rules: what the reader is shown, what is hidden, and how a score is counted. Every item is invented.

const item = (n: number, over: Partial<ExamItem> = {}): ExamItem => ({
  id: `i${n}`, kind: 'proposal', venture: 'publication', shown: `A synthetic rule number ${n}.`, verdict: n % 2 ? 'kept' : 'turned_down',
  decided_at: `2026-11-${String((n % 27) + 1).padStart(2, '0')}T10:00:00Z`, ...over,
})

describe('the exam set', () => {
  it('is a hundred decisions, and the bar is eighty', () => {
    expect(Object.values(EXAM_SHARE).reduce((a, b) => a + b, 0)).toBe(EXAM_SIZE)
    expect([EXAM_SIZE, EXAM_BAR]).toEqual([100, 80])
  })

  it('is counted by kind and by how his verdicts split, and named by a hash of what is in it', () => {
    const set = [item(1), item(2), item(3, { kind: 'title' }), item(4, { kind: 'rejection' })]
    expect(examCounts(set)).toEqual({ exam_items: 4, exam_proposals: 2, exam_titles: 1, exam_rejections: 1, exam_kept: 2, exam_turned_down: 2,
      exam_set: examSetHash(set) })
    expect(examSetHash(set)).toBe(examSetHash([...set]))
    expect(examSetHash(set)).not.toBe(examSetHash(set.slice(1)))
  })
})

describe('what the reader is shown', () => {
  const rules: ApprovedRule[] = [
    { venture: 'publication', statement: 'A synthetic rule approved earlier.', decided_at: '2026-10-01T10:00:00Z' },
    { venture: 'publication', statement: 'A synthetic rule approved later.', decided_at: '2026-12-01T10:00:00Z' },
    { venture: 'mindmake', statement: 'A synthetic rule of another venture.', decided_at: '2026-10-01T10:00:00Z' },
    { venture: 'publication', statement: 'A synthetic rule number 5.', decided_at: '2026-10-02T10:00:00Z' },
  ]

  it('is the item and the rules he had approved for that venture before it, never his verdict', () => {
    const text = renderExamItem(item(5), rules)
    expect(text).toBe([
      'Venture: Make Your Mind Up',
      'Rules he had approved for it:\n- A synthetic rule approved earlier.',
      '<item kind="proposal">',
      'A synthetic rule number 5.',
      '</item>',
    ].join('\n'))
    expect(text).not.toMatch(/kept|turned_down|approved later|another venture/)
  })

  it('says so when he had approved none yet', () => {
    expect(renderExamItem(item(5, { venture: 'heartside' }), rules)).toContain('Rules he had approved for it: none yet')
  })
})

describe('the score', () => {
  const db = (form: boolean): Db => ({
    query: async <T,>(sql: string) => (sql.includes('to_regclass') ? [{ ok: form }] : []) as T[],
    close: async () => {},
  })
  const reader = (say: (text: string, n: number) => 'kept' | 'turned_down' | null): Llm => {
    let n = 0
    return { model: 'stub', structured: async args => {
      const v = say((args.content[0] as { text: string }).text, n++)
      return v ? { failure: null, model: 'stub', data: { verdict: v, reason: 'A synthetic reason.' } as never } : { failure: 'refusal', model: 'stub', data: null }
    } }
  }
  const full = Array.from({ length: EXAM_SIZE }, (_, n) => item(n))

  it('passes a reader that calls eighty of a hundred his way, and fails one that calls seventy-nine', async () => {
    const right = (limit: number) => reader((_t, n) => (n < limit ? full[n]!.verdict : full[n]!.verdict === 'kept' ? 'turned_down' : 'kept'))
    expect(await scoreExam(db(true), right(80), full)).toMatchObject({ asked: 100, right: 80, failed: 0, pct: 80, passed: true })
    expect(await scoreExam(db(true), right(79), full)).toMatchObject({ right: 79, pct: 79, passed: false })
  })

  it('gives no verdict on the bar for a set that is not full, or when an item went unanswered', async () => {
    const all = reader((_t, n) => full[n]!.verdict)
    expect(await scoreExam(db(false), all, full.slice(0, 10))).toMatchObject({ asked: 10, right: 10, pct: 100, passed: null })
    const gaps = reader((_t, n) => (n === 0 ? null : full[n]!.verdict))
    expect(await scoreExam(db(true), gaps, full)).toMatchObject({ asked: 100, right: 99, failed: 1, pct: 100, passed: null })
  })

  it('never shows the reader the verdict it is scored on', async () => {
    const seen: string[] = []
    await scoreExam(db(true), reader(text => { seen.push(text); return 'kept' }), full.slice(0, 5))
    expect(seen).toHaveLength(5)
    expect(seen.join('\n')).not.toMatch(/turned_down|kept/)
  })
})
