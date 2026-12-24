import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { safeFields } from '../src/log.ts'
import { GOOGLE_SCOPES } from '../src/config.ts'
import { readOnly, DryRunWriteRefused, type Db } from '../src/db.ts'
import { judgeRun } from '../src/runs.ts'

// This repository and its Actions logs are public. These are the guards that
// keep Krish's words out of both, and keep the engine from writing where it
// must not.

describe('public logs', () => {
  it('drops anything that could carry his words or a claim', () => {
    const out = safeFields({
      stage: 'collect', seen: 12, excerpt: 'something he said', statement: 'a claim', title: 'a title',
      krish: 'his words', why: 'a reason', reason: 'an error that quotes a row',
    })
    expect(out).toEqual({ stage: 'collect', seen: 12 })
  })

  it('keeps per-source counters, but only as numbers', () => {
    expect(safeFields({ seen_git_taste: 5, new_drive: 'leak' })).toEqual({ seen_git_taste: 5 })
  })

  it('keeps the venture counts a dry run proves the split by, and never a venture named in text', () => {
    expect(safeFields({ venture_mismatch: 0, reports_unassigned: 2, venture_name: 'leak' })).toEqual({ venture_mismatch: 0, reports_unassigned: 2 })
  })

  it('keeps the harness job\'s repeat counts and its reading marker, and never a slug list', () => {
    expect(safeFields({
      repeated_corrections: 3, repeated_corrections_publication: 2, repeat_checks_written: 3, repeat_gate_caught: 1,
      repeat_envelopes_sent: 3, reading_marker_sent: true, clock: 'control-center', repeated_correction_slugs: 'a, b',
    })).toEqual({
      repeated_corrections: 3, repeated_corrections_publication: 2, repeat_checks_written: 3, repeat_gate_caught: 1,
      repeat_envelopes_sent: 3, reading_marker_sent: true, clock: 'control-center',
    })
  })

  it('keeps the North Star reading and the counts of what was held or cut off', () => {
    expect(safeFields({ tagger_routes_judged: 9, tagger_words: 'leak' })).toEqual({ tagger_routes_judged: 9 })
    expect(safeFields({ north_star_approved: 5, north_star_taste_rules: 2, north_star_words: 'leak', held_paused: 3, cut_off: true, github_run: '1/1' }))
      .toEqual({ north_star_approved: 5, north_star_taste_rules: 2, held_paused: 3, cut_off: true })
  })

  it('keeps the linking counts, and never a link or his note', () => {
    expect(safeFields({ requests_linked: 2, slides_folded: 4, notes_kept: 1, waiting_for_reading: 1, url: 'https://example.org/p/1', note: 'his words' }))
      .toEqual({ requests_linked: 2, slides_folded: 4, notes_kept: 1, waiting_for_reading: 1 })
  })
})

describe('Drive stays read-only', () => {
  it('asks Google for read-only scopes and nothing else', () => {
    expect(GOOGLE_SCOPES.every(s => s.endsWith('.readonly'))).toBe(true)
  })

  it('names no write scope anywhere in the source', () => {
    const files: string[] = []
    const walk = (d: string) => readdirSync(d).forEach(f => {
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (p.endsWith('.ts')) files.push(p)
    })
    walk('src')
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      expect(text, f).not.toMatch(/auth\/drive(\.file)?['"\s]|auth\/spreadsheets['"\s]|auth\/drive\.appdata/)
    }
  })
})

describe('dry runs', () => {
  it('refuse any write', async () => {
    const calls: string[] = []
    const db: Db = { query: async (sql: string) => { calls.push(sql); return [] }, close: async () => {} }
    const ro = readOnly(db)
    await ro.query('select 1')
    await expect(ro.query('insert into x values (1)', [], { write: true })).rejects.toBeInstanceOf(DryRunWriteRefused)
    expect(calls).toEqual(['select 1'])
  })
})

describe('a green run that produced nothing', () => {
  it('is a failure when there was real input', () => {
    expect(judgeRun(12, 0).status).toBe('failed')
  })
  it('is a skip when there was no input', () => {
    expect(judgeRun(0, 0).status).toBe('skipped')
  })
  it('is fine when a small input honestly yields nothing', () => {
    expect(judgeRun(2, 0).status).toBe('ok')
  })
})

describe('the closeout fold', () => {
  it('checks the hook against the hash the harness ships with it, never a second copy that goes stale', () => {
    const fold = readFileSync('.github/workflows/closeout-fold.yml', 'utf8')
    expect(fold).not.toMatch(/[0-9a-f]{64}/)
    expect(fold).toContain('.github/workflows/harness-repository-context.yml | sha256sum --check')
    const shipped = /([0-9a-f]{64})  \.claude\/hooks\/harness-closeout\.mjs/.exec(readFileSync('.github/workflows/harness-repository-context.yml', 'utf8'))![1]
    expect(shipped).toBe(createHash('sha256').update(readFileSync('.claude/hooks/harness-closeout.mjs')).digest('hex'))
  })
})

describe('every job\'s workflow', () => {
  const jobs = ['daily', 'weekly', 'harness', 'cards', 'rejections', 'retro']
  const read = (job: string) => readFileSync(`.github/workflows/taste-${job}.yml`, 'utf8')

  it.each(jobs)('%s takes the clock\'s name, and records a run GitHub cut off', job => {
    const text = read(job)
    expect(text).toMatch(/^ {6}clock:$/m)
    expect(text).toMatch(new RegExp(`engine ${job} [^\\n]*inputs\\.clock[^\\n]*'--clock'`))
    expect(text).toMatch(new RegExp(`if: cancelled\\(\\) && [^\\n]*!inputs\\.dry_run[^\\n]*\\n +run: pnpm -s engine cut-off ${job} [^\\n]*'--clock'`))
  })

  it.each(['daily', 'rejections', 'cards'])('%s reads content-engine with the run\'s own token', job => {
    expect(read(job)).toContain('CONTENT_ENGINE_READ_TOKEN: ${{ github.token }}')
  })
})
