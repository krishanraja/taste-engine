import { describe, expect, it } from 'vitest'
import type { Db } from '../src/db.ts'
import type { Llm } from '../src/llm.ts'
import {
  JUDGE_LIMIT, JUDGE_MAX_TOKENS, JUDGE_REV, JUDGE_SYSTEM, clearWithdrawn, conflictsOf, gradeOf, judgePending, labelKey, renderRow, resolve, ruleOf, settle, subjectGiven,
  supported, verbatim, wordsOf, type InForce, type JudgeAnswer, type JudgeRow,
} from '../src/judge/judge.ts'
import { safeFields } from '../src/log.ts'

// The judge's own rules: what a row was about, which phrases are his, and the grade. Every row here is invented.

const row = (over: Partial<JudgeRow> = {}): JudgeRow => ({
  id: 'e1', source: 'session_report', source_ref: 'report:r1', venture: 'publication', polarity: 'dislikes', lane: 'production',
  title: null, excerpt: 'the cover is too busy, I want one image because nobody reads a busy cover', meta: {},
  report_subject: null, report_subject_ref: null, report_meta: null, ...over,
})
const answer = (over: Partial<JudgeAnswer> = {}): JudgeAnswer => ({
  kind: 'taste', verdict: 'disliked', about: null, about_kind: null, part: 'The Cover', liked: null, disliked: 'too busy',
  wanted: 'one image', why_his: 'because nobody reads a busy cover', why_guess: null, standing: 'unknown', instruction: null,
  stands_alone: null, sense: null, topic: null, ...over,
})

describe('what a row was about', () => {
  it('takes what the session sent with its report, kind, link and part', () => {
    const r = row({ report_meta: { about: { kind: 'piece', ref: 'piece:abc', label: 'The chips carousel', part: 'The Cover' } } })
    expect(subjectGiven(r)).toEqual({ kind: 'piece', ref: 'piece:abc', label: 'The chips carousel', part: 'cover', origin: 'session' })
  })

  it('falls back to the report\'s subject line, and reads the kind from its reference', () => {
    expect(subjectGiven(row({ report_subject: 'An invented idea about chips', report_subject_ref: 'idea:42' })))
      .toEqual({ kind: 'idea', ref: 'idea:42', label: 'An invented idea about chips', part: null, origin: 'session' })
    expect(subjectGiven(row({ report_meta: { about: { kind: 'spaceship', label: 'Something else' } } }))?.kind).toBe('other')
  })

  it('is nothing when the session sent no label: an id alone names nothing', () => {
    expect(subjectGiven(row())).toBeNull()
    expect(subjectGiven(row({ report_meta: { about: { kind: 'piece', ref: 'piece:abc' } } }))).toBeNull()
  })

  it('takes it from the source where the source proves it', () => {
    expect(subjectGiven(row({ source: 'title_verdicts', source_ref: 't1', title: 'An invented title' })))
      .toEqual({ kind: 'title', ref: 't1', label: 'An invented title', part: 'title', origin: 'source' })
    expect(subjectGiven(row({ source: 'inspiration_page', source_ref: 'card-9', title: 'saved-clip.mp4' })))
      .toMatchObject({ kind: 'card', ref: 'card:card-9', label: 'saved-clip.mp4', origin: 'source' })
    expect(subjectGiven(row({ source: 'idea_triage', source_ref: 'i7', title: 'An invented idea' }))).toMatchObject({ kind: 'idea', ref: 'idea:i7' })
    expect(subjectGiven(row({ source: 'rejected_lines', source_ref: 'x', title: 'An invented line' }))).toMatchObject({ kind: 'draft', part: 'line' })
    expect(subjectGiven(row({ source: 'feedback_hist', source_ref: 'f', title: 'too_long' }))).toBeNull()
  })

  it('never names a "Say it" idea by his own words', () => {
    const said = subjectGiven(row({ source: 'inspiration_page', source_ref: 'said:c1', title: 'his own words as the card title' }))
    expect(said).toMatchObject({ kind: 'idea', ref: 'card:c1', label: 'An idea he said on the Inspiration page' })
  })

  it('masks anything secret-shaped in a label or a link', () => {
    const s = subjectGiven(row({ report_meta: { about: { kind: 'page', ref: 'https://example.org/p?token=abcdef123456', label: 'The page at someone@example.org' } } }))
    expect(s).toMatchObject({ ref: '[signed link]', label: 'The page at [email]' })
  })

  // A report filed with no subject can have one added later, matched to the conversation he said it in. It says so.
  it('keeps the origin of a subject recovered from the conversation he said it in', () => {
    const about = { kind: 'piece', label: 'The chips carousel', part: 'The Cover' }
    const recovered = row({ report_meta: { about: { ...about, origin: 'transcript' }, shown: 'An invented reply about a cover', recovered: { from: 'archive', at: '2026-12-30' } } })
    expect(subjectGiven(recovered)).toEqual({ kind: 'piece', ref: null, label: 'The chips carousel', part: 'cover', origin: 'transcript' })
    expect(resolve(recovered, answer(), 'm').judgement).toMatchObject({ about_label: 'The chips carousel', about_origin: 'transcript', grade: 'anchored' })
    expect(settle(recovered, { kind: 'no_content', verdict: 'approval', grade: 'set_aside' })).toMatchObject({ about_origin: 'transcript' })
  })

  it('reads any other origin, or none, as what the session sent', () => {
    const about = { kind: 'piece', label: 'The chips carousel' }
    for (const origin of [undefined, null, 'session', 'source', 'model_guess', 'Transcript', 7]) {
      expect(subjectGiven(row({ report_meta: { about: { ...about, origin } } }))?.origin).toBe('session')
    }
    expect(subjectGiven(row({ report_subject: 'An invented idea about chips', report_meta: { about: { origin: 'transcript' } } }))?.origin).toBe('session')
  })

  it('never takes a session\'s title, or the titles of its work, as the subject', () => {
    const coarse = row({ report_meta: { session_title: 'Chips carousel cover', session_work: ['Redraw the chips cover'], recovered: { from: 'session_title', at: '2026-12-30' } } })
    expect(subjectGiven(coarse)).toBeNull()
    expect(settle(coarse, { kind: 'no_content', verdict: 'approval', grade: 'set_aside' })).toMatchObject({ about_label: null, about_kind: null, about_origin: 'none' })
  })
})

describe('whose words are whose', () => {
  const words = wordsOf(row({ excerpt: 'cut', meta: { full_text: 'the  whole\ttext he typed, word for word', why_here: 'kept for the pacing' } }))

  it('reads the whole of a cut excerpt, and a card\'s typed fields', () => {
    expect(words).toEqual(['the whole text he typed, word for word', 'kept for the pacing'])
  })

  it('keeps a phrase only when it is in his words character for character', () => {
    expect(verbatim('whole text he typed', words)).toBe('whole text he typed')
    expect(verbatim('  whole   text he typed ', words)).toBe('whole text he typed')
    expect(verbatim('Whole text he typed', words)).toBeNull()
    expect(verbatim('whole text he wrote', words)).toBeNull()
    expect(verbatim('he', words)).toBeNull()
    expect(verbatim(null, words)).toBeNull()
  })

  it('drops a phrase that holds something secret-shaped, even when it is his', () => {
    const his = ['ring me on +44 20 7946 0958 about the cover']
    expect(verbatim('ring me on +44 20 7946 0958', his)).toBeNull()
    expect(verbatim('about the cover', his)).toBe('about the cover')
  })
})

describe('a subject the reader names from context', () => {
  const his = ['too busy, strip it back']

  it('stands only when every word that carries meaning is in his words or the context', () => {
    expect(supported('the chips carousel cover', his, ['Chips carousel cover'])).toBe('the chips carousel cover')
    expect(supported('the busy cover of the Carousel', his, [null, 'Chips carousel cover'])).toBe('the busy cover of the Carousel')
    expect(supported('the launch video', his, ['Chips carousel cover'])).toBeNull()
    expect(supported('the chips carousel thumbnail', his, ['Chips carousel cover'])).toBeNull()
  })

  it('is nothing with no context, with no word that carries meaning, or with anything secret-shaped', () => {
    expect(supported('busy', his, [])).toBeNull()
    expect(supported('busy', his, [null, null])).toBeNull()
    expect(supported('the of', his, ['Chips carousel cover'])).toBeNull()
    expect(supported(null, his, ['Chips carousel cover'])).toBeNull()
    expect(supported('cover for someone@example.org', his, ['Cover for someone@example.org'])).toBeNull()
    expect(supported(`cover ${'cover '.repeat(40)}`, his, ['Chips carousel cover'])).toBeNull()
  })
})

describe('the fixed rules', () => {
  it('set a bare approval aside as no content, and keep what he said yes to', () => {
    const r = row({ excerpt: 'Approve direction', report_meta: { about: { kind: 'draft', label: 'Cover direction B' } } })
    expect(ruleOf(r)).toEqual({ kind: 'no_content', verdict: 'approval', grade: 'set_aside' })
    expect(settle(r, ruleOf(r)!)).toMatchObject({ grade: 'set_aside', about_label: 'Cover direction B', about_origin: 'session', in_force: false, model: null })
  })

  it('set aside text that is not his typing', () => {
    expect(ruleOf(row({ excerpt: 'You are an expert editor. Return a list of fixes for the cut.' })))
      .toEqual({ kind: 'not_his_words', verdict: 'none', grade: 'set_aside' })
  })

  it('leave everything else to the reader', () => {
    expect(ruleOf(row())).toBeNull()
  })
})

describe('the grade', () => {
  const base = { kind: 'taste', verdict: 'disliked', about_label: 'The chips carousel', about_origin: 'session', standing: 'unknown', instruction: null, scope: {} } as const

  it('is anchored when the session or the source says what it was about and he said what he thought', () => {
    expect(gradeOf(base)).toBe('anchored')
    expect(gradeOf({ ...base, about_origin: 'source' })).toBe('anchored')
  })

  it('is anchored when the subject was recovered from the conversation he said it in', () => {
    expect(gradeOf({ ...base, about_origin: 'transcript' })).toBe('anchored')
    expect(gradeOf({ ...base, about_origin: 'transcript', verdict: 'none' })).toBe('unanchored')
  })

  it('is partial when the subject is only read out of his own words', () => {
    expect(gradeOf({ ...base, about_origin: 'model_guess' })).toBe('partial')
  })

  it('is partial for a standing instruction with no subject, which can stand without one', () => {
    expect(gradeOf({ ...base, about_label: null, about_origin: 'none', verdict: 'instruction', standing: 'lasting', instruction: 'never put a question mark in a title', scope: { stands_alone: true } })).toBe('partial')
  })

  it('is unanchored with no subject, or with nothing he thought: held, never counted', () => {
    expect(gradeOf({ ...base, about_label: null, about_origin: 'none' })).toBe('unanchored')
    expect(gradeOf({ ...base, verdict: 'none' })).toBe('unanchored')
    expect(gradeOf({ ...base, about_label: null, about_origin: 'none', verdict: 'instruction', standing: 'one_off', instruction: 'swap that image' })).toBe('unanchored')
  })

  it('is set aside for anything that is not taste', () => {
    for (const kind of ['way_of_working', 'not_his_words', 'no_content'] as const) expect(gradeOf({ ...base, kind })).toBe('set_aside')
  })
})

describe('what the reader\'s answer becomes', () => {
  it('keeps his phrases, the element and his reason, on the subject the session gave', () => {
    const r = row({ report_meta: { about: { kind: 'piece', ref: 'piece:abc', label: 'The chips carousel' }, shown: 'A cover with four images', reader: 'founders' } })
    const { judgement: j, dropped } = resolve(r, answer(), 'stub-model')
    expect(dropped).toBe(0)
    expect(j).toMatchObject({
      about_kind: 'piece', about_ref: 'piece:abc', about_label: 'The chips carousel', about_part: 'cover', about_origin: 'session',
      shown: 'A cover with four images', reader: 'founders', verdict: 'disliked', disliked: 'too busy', wanted: 'one image',
      why: 'because nobody reads a busy cover', why_origin: 'krish', kind: 'taste', grade: 'anchored', in_force: false, model: 'stub-model',
    })
  })

  it('never lets the reader invent a subject: one that is not his words is dropped, and the row is held', () => {
    const { judgement: j, dropped } = resolve(row(), answer({ about: 'the launch video', about_kind: 'piece' }), 'm')
    expect(dropped).toBe(1)
    expect(j).toMatchObject({ about_label: null, about_kind: null, about_origin: 'none', grade: 'unanchored' })
  })

  it('takes a subject the reader quotes from his own words as a guess, graded partial', () => {
    const { judgement: j } = resolve(row(), answer({ about: 'the cover', about_kind: 'asset' }), 'm')
    expect(j).toMatchObject({ about_label: 'the cover', about_kind: 'asset', about_origin: 'model_guess', grade: 'partial' })
  })

  it('drops a phrase that is not his words, and labels a reason it guessed as a guess', () => {
    const { judgement: j, dropped } = resolve(row(), answer({ about: 'the cover', disliked: 'far too busy', why_his: 'since it is cluttered', why_guess: 'A busy cover is not read.' }), 'm')
    expect(dropped).toBe(2)
    expect(j).toMatchObject({ disliked: null, why: 'A busy cover is not read.', why_origin: 'model_guess' })
  })

  it('puts a lasting taste instruction in force in his exact words, with its sense and topic', () => {
    const r = row({ excerpt: 'never put a question mark in a title again' })
    const { judgement: j } = resolve(r, answer({ verdict: 'instruction', part: 'the title', disliked: null, wanted: null, why_his: null,
      standing: 'lasting', instruction: 'never put a question mark in a title again', stands_alone: true, sense: 'avoid', topic: 'Question mark title' }), 'm')
    expect(j).toMatchObject({ grade: 'partial', in_force: true, instruction: 'never put a question mark in a title again',
      scope: { venture: 'publication', sense: 'avoid', topic: 'question mark title' } })
  })

  // Ruling (Krish, 2026-12-30): "yes, hold the instructions that make no sense alone".
  it('holds a lasting instruction that makes no sense alone, whatever its subject', () => {
    const r = row({ excerpt: 'either is fine as long as people stop and look' })
    const instr = { verdict: 'instruction', part: null, disliked: null, wanted: null, why_his: null, standing: 'lasting',
      instruction: 'either is fine as long as people stop and look' } as const
    // No subject: held and counted toward nothing. An answer that leaves the question open is a no.
    for (const stands_alone of [false, null]) {
      expect(resolve(r, answer({ ...instr, stands_alone }), 'm').judgement).toMatchObject({ grade: 'unanchored', in_force: false, scope: { stands_alone: false } })
    }
    // A subject keeps what he said on file, but does not put a sentence nobody could follow in force.
    const sent = row({ excerpt: 'either is fine as long as people stop and look', report_subject: 'The chips cover' })
    expect(resolve(sent, answer({ ...instr, stands_alone: false }), 'm').judgement).toMatchObject({ grade: 'anchored', in_force: false })
    expect(resolve(sent, answer({ ...instr, stands_alone: true }), 'm').judgement).toMatchObject({ grade: 'anchored', in_force: true })
  })

  it('counts the instructions it held because they make no sense alone', async () => {
    const db: Db = { query: async <T,>(sql: string) => (sql.includes('to_regclass') ? [{ ok: true }]
      : sql.includes('from public.taste_evidence e') && !sql.includes('j.in_force') ? [row({ id: 'e9', excerpt: 'always do it like the second one' })] : []) as T[], close: async () => {} }
    const model: Llm = { model: 'stub', structured: async () => ({ failure: null, model: 'stub', data: answer({ verdict: 'instruction', part: null, disliked: null,
      wanted: null, why_his: null, standing: 'lasting', instruction: 'always do it like the second one', stands_alone: false }) as never }) }
    expect(await judgePending(db, model, 'run', { write: true })).toMatchObject({ judged: 1, inForce: 0, notAlone: 1, unanchored: 1 })
  })

  it('puts nothing in force that is a one-off steer, about how he is worked with, or not his exact sentence', () => {
    const r = row({ excerpt: 'never put a question mark in a title again' })
    const instr = { verdict: 'instruction', disliked: null, wanted: null, why_his: null, instruction: 'never put a question mark in a title again', stands_alone: true } as const
    expect(resolve(r, answer({ ...instr, standing: 'one_off' }), 'm').judgement.in_force).toBe(false)
    expect(resolve(r, answer({ ...instr, standing: 'lasting', kind: 'way_of_working' }), 'm').judgement).toMatchObject({ in_force: false, grade: 'set_aside' })
    expect(resolve(r, answer({ ...instr, standing: 'lasting', instruction: 'Never use question marks in titles.' }), 'm').judgement)
      .toMatchObject({ in_force: false, instruction: null, grade: 'unanchored' })
  })

  it('lets the session say whether it is lasting, over the reader', () => {
    const r = row({ excerpt: 'never put a question mark in a title again', report_meta: { standing: 'one_off' } })
    expect(resolve(r, answer({ verdict: 'instruction', standing: 'lasting', stands_alone: true, instruction: 'never put a question mark in a title again' }), 'm').judgement)
      .toMatchObject({ standing: 'one_off', in_force: false })
  })

  it('lets a verdict the source records stand when the reader finds none in his words', () => {
    const r = row({ source: 'title_verdicts', source_ref: 't1', title: 'An invented title', polarity: 'likes', excerpt: 'this is the one for the chips piece' })
    expect(resolve(r, answer({ verdict: 'none', part: null, disliked: null, wanted: null, why_his: null }), 'm').judgement)
      .toMatchObject({ verdict: 'liked', grade: 'anchored', about_origin: 'source' })
  })

  // Coarse recovery: a report from a session whose conversation cannot be read back carries only that session's title,
  // or the titles of the work it made around then. Invented titles only.
  const pointing = { excerpt: 'this is too busy, strip it back' }
  const guess = { about: 'the chips carousel cover', about_kind: 'piece', disliked: 'too busy', wanted: 'strip it back', why_his: null } as const

  it('takes a subject the reader names from the session\'s title as a guess, graded partial', () => {
    const r = row({ ...pointing, report_meta: { session_title: 'Chips carousel cover', recovered: { from: 'session_title', at: '2026-12-30' } } })
    const { judgement: j, dropped } = resolve(r, answer(guess), 'm')
    expect(dropped).toBe(0)
    expect(j).toMatchObject({ about_label: 'the chips carousel cover', about_kind: 'piece', about_ref: null, about_origin: 'model_guess', grade: 'partial',
      shown: null, in_force: false })
  })

  it('takes one named from the work that session made in the same way', () => {
    const r = row({ ...pointing, report_meta: { session_work: ['Redraw the chips carousel cover', 'Fix a typo'], recovered: { from: 'session_work', at: '2026-12-30' } } })
    expect(resolve(r, answer(guess), 'm').judgement).toMatchObject({ about_label: 'the chips carousel cover', about_origin: 'model_guess', grade: 'partial' })
  })

  it('holds a row with only a session title when the reader names no subject: the title is never the subject', () => {
    const r = row({ ...pointing, report_meta: { session_title: 'Chips carousel cover', session_work: ['Redraw the chips carousel cover'] } })
    const { judgement: j, dropped } = resolve(r, answer({ ...guess, about: null, about_kind: null }), 'm')
    expect(dropped).toBe(0)
    expect(j).toMatchObject({ about_label: null, about_kind: null, about_origin: 'none', grade: 'unanchored' })
    expect(JSON.stringify(j)).not.toContain('Chips carousel cover')
    expect(JSON.stringify(j)).not.toContain('Redraw')
  })

  it('drops a subject the reader names that neither his words nor the context hold, and holds the row', () => {
    const r = row({ ...pointing, report_meta: { session_title: 'Chips carousel cover' } })
    const { judgement: j, dropped } = resolve(r, answer({ ...guess, about: 'the launch video' }), 'm')
    expect(dropped).toBe(1)
    expect(j).toMatchObject({ about_label: null, about_origin: 'none', grade: 'unanchored' })
  })

  it('keeps a subject that was given over anything the reader names from the session\'s title', () => {
    const r = row({ ...pointing, report_meta: { about: { kind: 'draft', label: 'Cover direction B', origin: 'transcript' }, session_title: 'Chips carousel cover' } })
    expect(resolve(r, answer(guess), 'm')).toMatchObject({ dropped: 0, judgement: { about_label: 'Cover direction B', about_origin: 'transcript', grade: 'anchored' } })
  })

  it('shows the reader the session\'s title and the work it made, each on its own line, on one line, cut and scrubbed', () => {
    const r = row({ report_meta: {
      shown: 'A cover with four images',
      session_title: `Chips cover\nfor someone@example.org token=abcdef1234567890 ${'and more words '.repeat(20)}`,
      session_work: ['Redraw the chips cover', `Send it to someone@example.org\twith password: hunter2hunter2 ${'x'.repeat(200)}`, 'Fix a typo', 'A fourth title that is left out'],
    } })
    const lines = renderRow(r).split('\n')
    expect(lines.slice(0, 3)).toEqual([
      '<said source="session_report" lane="production">', 'What it was about: not given', 'What he was looking at: A cover with four images'])
    const title = lines[3]!
    expect(title.startsWith('The work session he said it in was titled: Chips cover for [email] [credential] and more words')).toBe(true)
    expect(Array.from(title.slice('The work session he said it in was titled: '.length)).length).toBeLessThanOrEqual(200)
    const work = lines[4]!
    expect(work.startsWith('Work that session made around then: Redraw the chips cover; Send it to [email] with [credential]')).toBe(true)
    expect(work.endsWith('; Fix a typo')).toBe(true)
    for (const part of work.slice('Work that session made around then: '.length).split('; ')) expect(Array.from(part).length).toBeLessThanOrEqual(160)
    expect(lines[5]).toBe('Krish said: the cover is too busy, I want one image because nobody reads a busy cover')
    expect(lines).toHaveLength(7)
    const whole = lines.join('\n')
    for (const secret of ['someone@example.org', 'abcdef1234567890', 'hunter2hunter2', 'A fourth title']) expect(whole).not.toContain(secret)
  })

  it('ignores a session title or a list of work that is not what it should be', () => {
    for (const session_work of [null, 'Redraw the chips cover', 7, { 0: 'Redraw the chips cover' }, ['Redraw the chips cover', 7], [['Redraw the chips cover']], [], ['', '  ']]) {
      const r = row({ ...pointing, report_meta: { session_work, session_title: ['Chips carousel cover'] } })
      expect(renderRow(r)).not.toMatch(/Work that session made|The work session he said it in/)
      // With no context left, a subject that is not his words is dropped as before.
      expect(resolve(r, answer(guess), 'm')).toMatchObject({ dropped: 1, judgement: { about_label: null, grade: 'unanchored' } })
    }
    expect(renderRow(row({ report_meta: { session_title: '   ' } }))).not.toContain('The work session')
  })

  it('tells the reader what those lines are, and that a subject named from them is a guess', () => {
    expect(JUDGE_SYSTEM).toContain('"The work session he said it in was titled"')
    expect(JUDGE_SYSTEM).toContain('"Work that session made around then"')
    expect(JUDGE_SYSTEM).toContain('a subject named this way is a guess')
    // A job to do once is never a standing instruction (read by hand on 2026-12-31: four of 28 in force were jobs).
    expect(JUDGE_SYSTEM).toContain('or a job to do once, however broad it sounds')
    expect(JUDGE_SYSTEM).toContain('If his words and that context do not support a subject, and none was given, about is null.')
  })

  it('shows the reader what was given and what he was looking at, and his words as his', () => {
    const r = row({ report_meta: { about: { kind: 'piece', label: 'The chips carousel', part: 'cover' }, shown: 'A cover with four images' } })
    expect(renderRow(r)).toBe([
      '<said source="session_report" lane="production">',
      'What it was about (given): The chips carousel (cover)',
      'What he was looking at: A cover with four images',
      'Krish said: the cover is too busy, I want one image because nobody reads a busy cover',
      '</said>',
    ].join('\n'))
    expect(renderRow(row())).toContain('What it was about: not given')
  })
})

describe('two in-force instructions that contradict', () => {
  const one = (over: Partial<InForce>): InForce => ({
    id: 'j1', evidence_id: 'e1', venture: 'publication', about_kind: 'title', about_part: 'title', about_label: null, about_origin: 'none',
    sense: 'avoid', topic: 'question mark title', instruction: 'an invented instruction', said_at: '2026-11-01T10:00:00Z', ...over,
  })

  it('are the same venture, kind, element and topic with the opposite sense, older first', () => {
    const older = one({})
    const newer = one({ id: 'j2', evidence_id: 'e2', sense: 'do', said_at: '2026-12-01T10:00:00Z' })
    expect(conflictsOf([newer, older])).toEqual([{ venture: 'publication', older, newer }])
  })

  it('are not found across ventures, elements or topics, or when both pull the same way', () => {
    const a = one({})
    expect(conflictsOf([a, one({ id: 'j2', sense: 'do', venture: 'mindmake' })])).toEqual([])
    expect(conflictsOf([a, one({ id: 'j2', sense: 'do', about_part: 'cover' })])).toEqual([])
    expect(conflictsOf([a, one({ id: 'j2', sense: 'do', topic: 'title length' })])).toEqual([])
    expect(conflictsOf([a, one({ id: 'j2' })])).toEqual([])
    expect(conflictsOf([one({ topic: null }), one({ id: 'j2', sense: 'do', topic: null })])).toEqual([])
  })

  it('matches labels however they were cased or articled', () => {
    expect(labelKey('The Cover')).toBe('cover')
    expect(labelKey('  caption-font ')).toBe('caption font')
    expect(labelKey('')).toBeNull()
  })
})

describe('the stage', () => {
  const rows = [
    row({ id: 'e1', excerpt: 'yes' }),
    row({ id: 'e2', excerpt: 'the cover is too busy' }),
    row({ id: 'e3', excerpt: 'the music is too loud under the voice' }),
  ]
  function fakeDb(there: boolean) {
    const log: Array<{ sql: string; params: unknown[]; write: boolean }> = []
    const db: Db = {
      async query<T>(sql: string, params: unknown[] = [], o?: { write?: boolean }) {
        log.push({ sql, params, write: Boolean(o?.write) })
        if (sql.includes("to_regclass('public.taste_judgements')")) return [{ ok: there }] as T[]
        if (sql.includes('to_regclass')) return [{ ok: true }] as T[]
        if (sql.includes('from public.taste_evidence e') && !sql.includes('j.in_force')) return rows as T[]
        return [] as T[]
      },
      close: async () => {},
    }
    return { db, log }
  }
  const llm = (calls: { n: number }): Llm => ({ model: 'stub', structured: async () => {
    calls.n++
    return { failure: null, model: 'stub', data: answer({ about: null, disliked: null, wanted: null, why_his: null }) as never }
  } })

  it('writes nothing, asks no model and fails nothing while the table is missing', async () => {
    const calls = { n: 0 }
    const { db, log } = fakeDb(false)
    const r = await judgePending(db, llm(calls), 'run', { write: true })
    expect(r).toMatchObject({ missing: true, withdrawn: 0, strikesKept: 0, pending: 0, judged: 0 })
    expect(calls.n).toBe(0)
    expect(log.some(l => l.write)).toBe(false)
    expect(log.some(l => /from public\.taste_judgements|taste_judgements j/.test(l.sql))).toBe(false)
  })

  // He takes an answer back, or changes it: a collector withdraws the evidence row, and its judgement must stop holding
  // his phrases in the same run. Invented ids only.
  function clearingDb(there: boolean, counts = { gone: 2, emptied: 1 }) {
    const { db, log } = fakeDb(there)
    const clearing: Db = { ...db, query: async <T,>(sql: string, params: unknown[] = [], o?: { write?: boolean }) => {
      const rows = await db.query<T>(sql, params, o)
      if (sql.includes('delete from public.taste_judgements')) return [{ id: 'j1' }, { id: 'j2' }] as T[]
      if (sql.includes('update public.taste_judgements j') && sql.includes('instruction = null')) return [{ id: 'j3' }] as T[]
      if (sql.includes('as gone')) return [counts] as T[]
      return rows
    } }
    return { db: clearing, log }
  }

  it('first clears the judgements of evidence he has withdrawn, and counts them', async () => {
    const { db, log } = clearingDb(true)
    const r = await judgePending(db, null, 'run', { write: true })
    expect(r).toMatchObject({ missing: false, withdrawn: 3, strikesKept: 1, pending: 3 })
    const writes = log.filter(l => l.write).map(l => l.sql)
    const emptied = writes.findIndex(q => q.includes('update public.taste_judgements j') && q.includes('instruction = null'))
    const deleted = writes.findIndex(q => q.includes('delete from public.taste_judgements'))
    const inserted = writes.findIndex(q => q.includes('insert into public.taste_judgements'))
    expect(emptied).toBe(0)
    expect(deleted).toBe(1)
    expect(inserted).toBeGreaterThan(deleted)
    // Only rows whose evidence is withdrawn. One he struck is emptied and kept; only one he never struck is deleted.
    for (const q of [writes[emptied]!, writes[deleted]!]) expect(q).toContain('e.withdrawn_at is not null')
    expect(writes[deleted]).toContain('j.struck_at is null')
    expect(writes[emptied]).toContain('j.struck_at is not null')
    expect(writes[emptied]).not.toMatch(/struck_at\s*=|struck_note\s*=/)
    for (const column of ['about_ref', 'about_label', 'about_part', 'shown', 'reader', 'liked', 'disliked', 'wanted', 'why', 'instruction']) {
      expect(writes[emptied]).toMatch(new RegExp(`\\b${column} = null`))
    }
    expect(writes[emptied]).toContain('in_force = false')
  })

  it('in a dry run only counts what it would clear', async () => {
    const { db, log } = clearingDb(true)
    expect(await judgePending(db, null, 'run', { write: false })).toMatchObject({ withdrawn: 3, strikesKept: 1 })
    expect(log.some(l => l.write)).toBe(false)
    expect(log.some(l => /delete from|update public/.test(l.sql))).toBe(false)
    // Nothing withdrawn, or a count the database did not give: nothing is cleared and nothing fails.
    expect(await clearWithdrawn(clearingDb(true, { gone: 0, emptied: 0 }).db, false)).toEqual({ withdrawn: 0, strikesKept: 0 })
    expect(await clearWithdrawn(fakeDb(true).db, false)).toEqual({ withdrawn: 0, strikesKept: 0 })
    expect(await clearWithdrawn(fakeDb(true).db, true)).toEqual({ withdrawn: 0, strikesKept: 0 })
  })

  it('with the table missing a dry run clears and counts nothing', async () => {
    const { db, log } = clearingDb(false)
    expect(await judgePending(db, null, 'run', { write: false })).toMatchObject({ missing: true, withdrawn: 0, strikesKept: 0, pending: 3 })
    expect(log.some(l => /delete from|update public|as gone/.test(l.sql))).toBe(false)
  })

  it('in a dry run reads anyway, for the preview, and writes nothing', async () => {
    const calls = { n: 0 }
    const { db, log } = fakeDb(false)
    const r = await judgePending(db, llm(calls), 'run', { write: false })
    expect(r).toMatchObject({ missing: true, pending: 3, byRule: 1, asked: 2, judged: 3 })
    expect(r.preview).toHaveLength(3)
    expect(log.some(l => l.write)).toBe(false)
  })

  it('settles what the rules can with no model, and leaves the rest waiting', async () => {
    const { db, log } = fakeDb(true)
    const r = await judgePending(db, null, 'run', { write: true })
    expect(r).toMatchObject({ pending: 3, byRule: 1, asked: 0, waiting: 2, judged: 1, setAside: 1 })
    const insert = log.find(l => l.write && l.sql.includes('insert into public.taste_judgements'))!
    expect(insert.params[1]).toBe(JUDGE_REV)
    expect(JSON.parse(String(insert.params[0]))).toMatchObject([{ evidence_id: 'e1', kind: 'no_content', verdict: 'approval', grade: 'set_aside' }])
  })

  it('asks the model once for each remaining row, with the prompt cached, and never past its limit', async () => {
    const calls = { n: 0 }
    const cached: boolean[] = []
    const { db } = fakeDb(true)
    const counting: Llm = { model: 'stub', structured: async args => { cached.push(Boolean(args.cache)); return llm(calls).structured(args) } }
    expect(await judgePending(db, counting, 'run', { write: true, limit: 1 })).toMatchObject({ asked: 1, waiting: 1, byRule: 1, judged: 2, unanchored: 1 })
    expect(calls.n).toBe(1)
    expect(cached).toEqual([true])
    expect(JUDGE_LIMIT).toBe(150)
  })

  it('counts a row the model would not answer as failed and writes no judgement for it', async () => {
    const { db } = fakeDb(true)
    const refuse: Llm = { model: 'stub', structured: async () => ({ data: null, failure: 'refusal', model: 'stub' }) }
    expect(await judgePending(db, refuse, 'run', { write: true })).toMatchObject({ asked: 2, failed: 2, failures: { refusal: 2 }, judged: 1 })
  })

  // The first real run (2026-12-30) lost 24 of 150 rows and could not say why: the model's thinking counts toward the
  // answer's limit, and the limit was 2000.
  it('leaves room for the thinking before the answer, and says why each failed row failed', async () => {
    const { db } = fakeDb(true)
    const limits: Array<number | undefined> = []
    let n = 0
    const failing: Llm = { model: 'stub', structured: async args => {
      limits.push(args.maxTokens)
      if (n++ === 0) return { data: null, failure: 'max_tokens', model: 'stub' }
      throw new Error('a message that could quote his words')
    } }
    const r = await judgePending(db, failing, 'run', { write: true })
    expect(r).toMatchObject({ asked: 2, failed: 2, failures: { max_tokens: 1, error: 1 } })
    expect(limits).toEqual([JUDGE_MAX_TOKENS, JUDGE_MAX_TOKENS])
    expect(JUDGE_MAX_TOKENS).toBeGreaterThanOrEqual(16000)
    const cut: Llm = { model: 'stub', structured: async () => ({ data: null, failure: 'unparsed', detail: 'json', model: 'stub' }) }
    expect((await judgePending(fakeDb(true).db, cut, 'run', { write: true })).failures).toEqual({ 'unparsed (json)': 2 })
  })

  it('writes a row again with no phrase of his when the database refuses it, and counts one it refuses twice', async () => {
    const { db, log } = fakeDb(true)
    let inserts = 0
    const picky: Db = { ...db, query: async <T,>(sql: string, params: unknown[] = [], o?: { write?: boolean }) => {
      if (sql.includes('insert into public.taste_judgements')) {
        inserts++
        const sent = JSON.parse(String(params[0])) as Array<{ evidence_id: string; disliked: string | null }>
        // The batch, then e2 alone with its phrase, are refused; e3 is refused every time.
        if (sent.length > 1 || sent[0]!.evidence_id === 'e3' || sent[0]!.disliked) throw new Error('refused')
      }
      return db.query<T>(sql, params, o)
    } }
    const model: Llm = { model: 'stub', structured: async () => ({ failure: null, model: 'stub',
      data: answer({ about: 'the cover', about_kind: 'asset', disliked: 'too busy', wanted: null, why_his: null }) as never }) }
    const r = await judgePending(picky, model, 'run', { write: true })
    // e1 by rule, e2 without its phrase; e3 refused twice. e3's own answer had no phrase of his to keep (its words differ).
    expect(r).toMatchObject({ judged: 2, refused: 1 })
    expect(inserts).toBeGreaterThan(3)
    const kept = log.filter(l => l.write && l.sql.includes('insert into public.taste_judgements')).map(l => JSON.parse(String(l.params[0])) as Array<Record<string, unknown>>)
    expect(kept.flat().find(j => j.evidence_id === 'e2')).toMatchObject({ disliked: null, about_label: null, grade: 'unanchored' })
  })

  it('logs its counts and nothing else', () => {
    expect(safeFields({ judgements_table_missing: 1, in_force_conflicts: 2, judge_anchored: 5, judge_withdrawn: 3, judge_strikes_kept: 1, judge_words: 'leak', sitting_questions: 4, exam_items: 100 }))
      .toEqual({ judgements_table_missing: 1, in_force_conflicts: 2, judge_anchored: 5, judge_withdrawn: 3, judge_strikes_kept: 1, sitting_questions: 4, exam_items: 100 })
  })
})
