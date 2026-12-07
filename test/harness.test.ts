import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import * as harness from '../src/publish/harness.ts'
import { syncPull, githubApi, hashLine, type GitHubApi, type PullFile } from '../src/publish/harness.ts'
import { contentHash } from '../src/hash.ts'
import { readOnly, type Db } from '../src/db.ts'
import { readRepeats } from '../src/publish/repeats.ts'
import { recordRepeatChecks, REPEAT_TABLES_SQL, EVIDENCE_STANDARDS_SQL, LAYER_STANDARDS_SQL, GATE_RUNS_SQL } from '../src/publish/repeatStandards.ts'

// Synthetic files only. No real taste data is ever committed here.
const BRANCH = 'synthetic/branch'
const A = 'docs/a.md', B = 'docs/b.md'
const files = (a: string, b: string): PullFile[] => [{ path: A, text: a, message: 'a' }, { path: B, text: b, message: 'b' }]
const set = files('alpha\n', 'beta\n')
const asMap = (fs: PullFile[]) => Object.fromEntries(fs.map(f => [f.path, f.text]))
const setHash = (fs: PullFile[]) => contentHash(fs.map(f => ({ path: f.path, text: f.text })))
const body = (hash: string) => `A synthetic set.\n\n${hashLine(hash)}`
const sync = (gh: GitHubApi, fs: PullFile[], write = true) => syncPull(gh, { files: fs, branch: BRANCH, base: 'main', write, title: 'Synthetic', body })

type Closed = Array<{ number: number; merged: boolean; body: string }>
function fakeGitHub(onMain: Record<string, string>, open: number | null = null, opts: { branch?: Record<string, string>; closed?: Closed } = {}) {
  const calls: string[] = []
  const bodies: string[] = []
  const gh: GitHubApi = {
    readFile: async (path, ref) => {
      const on = ref === 'main' ? onMain : ref === BRANCH ? opts.branch ?? {} : {}
      return path in on ? { text: on[path]!, sha: `sha-${path}` } : null
    },
    resetBranch: async (b) => { calls.push(`reset ${b}`) },
    writeFile: async (path) => { calls.push(`write ${path}`) },
    openPull: async () => open,
    closedPulls: async () => { calls.push('closed'); return opts.closed ?? [] },
    createPull: async (_b, _base, _t, b) => { calls.push('create'); bodies.push(b); return 7 },
    updatePull: async (n, b) => { calls.push(`update ${n}`); bodies.push(b) },
  }
  return { gh, calls, bodies }
}

describe('approved taste rules never go to ai-harness by pull request', () => {
  // Ruling (Krish, 2026-12-07): ai-harness #340, the approved taste rules made public, is fine to close, now and in
  // future. ai-harness is public; sessions read his rules privately through Control Center's get_approved_taste.
  it('exports no syncer, renderer or branch for it', () => {
    for (const name of ['syncHarness', 'renderApproved', 'HARNESS_FILES', 'SYNC_BRANCH', 'APPROVED_SQL', 'pullBody']) {
      expect(name in harness).toBe(false)
    }
  })
  it('names its branch and the skills\' rules files nowhere in src', () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap(n => {
      const p = join(d, n)
      return statSync(p).isDirectory() ? walk(p) : [p]
    })
    const hits = walk('src').filter(p => /taste\/approved-rules|references\/approved-taste\.md/.test(readFileSync(p, 'utf8')))
    expect(hits).toEqual([])
  })
})

describe('syncPull', () => {
  it('does nothing when the base already holds the files', async () => {
    const { gh, calls } = fakeGitHub(asMap(set))
    expect(await sync(gh, set)).toEqual({ changed: 0, written: 0, pull: null, declined: null })
    expect(calls).toEqual([])
  })
  it('proposes changed files on the branch and opens one pull request that names its set', async () => {
    const { gh, calls, bodies } = fakeGitHub({})
    expect(await sync(gh, set)).toEqual({ changed: 2, written: 2, pull: 7, declined: null })
    expect(calls).toEqual(['closed', `reset ${BRANCH}`, `write ${A}`, `write ${B}`, 'create'])
    expect(bodies[0]).toBe(body(setHash(set)))
  })
  it('leaves the files of an open pull request alone when its branch already holds them, and names the set in its body', async () => {
    const { gh, calls, bodies } = fakeGitHub({}, 12, { branch: asMap(set) })
    expect(await sync(gh, set)).toEqual({ changed: 2, written: 0, pull: 12, declined: null })
    expect(calls).toEqual(['update 12'])
    expect(bodies).toEqual([body(setHash(set))])
  })
  it('writes a changed set onto an open pull request without ever resetting its branch', async () => {
    // A reset makes the head equal main, and GitHub closes the pull request: the machine's close then read as his
    // decline (ai-harness #193). So an open pull request's branch only ever gains commits.
    const { gh, calls } = fakeGitHub({}, 12, { branch: asMap(files('old\n', 'older\n')) })
    expect(await sync(gh, set)).toEqual({ changed: 2, written: 2, pull: 12, declined: null })
    expect(calls).toEqual([`write ${A}`, `write ${B}`, 'update 12'])
  })
  it('writes only the file that changed onto an open pull request', async () => {
    const { gh, calls } = fakeGitHub({}, 12, { branch: asMap(files('alpha\n', 'old\n')) })
    expect((await sync(gh, set)).written).toBe(1)
    expect(calls).toEqual([`write ${B}`, 'update 12'])
  })
  it('never opens again a set he closed without merging', async () => {
    const { gh, calls } = fakeGitHub({}, null, { closed: [{ number: 9, merged: false, body: body(setHash(set)) }] })
    expect(await sync(gh, set)).toEqual({ changed: 2, written: 0, pull: null, declined: 9 })
    expect(calls).toEqual(['closed'])
  })
  it('opens a pull request for a set he has not declined: a changed set, or one only merged before', async () => {
    const otherSet = fakeGitHub({}, null, { closed: [{ number: 9, merged: false, body: body(setHash(files('x\n', 'y\n'))) }] })
    expect((await sync(otherSet.gh, set)).pull).toBe(7)
    const merged = fakeGitHub({}, null, { closed: [{ number: 8, merged: true, body: body(setHash(set)) }] })
    expect((await sync(merged.gh, set)).pull).toBe(7)
  })
  it('writes nothing on a dry run', async () => {
    const dry = fakeGitHub({})
    expect(await sync(dry.gh, set, false)).toEqual({ changed: 2, written: 0, pull: null, declined: null })
    expect(dry.calls).toEqual([])
  })
})

describe('githubApi', () => {
  it('reads closed pull requests with whether each was merged, and updates a body', async () => {
    const seen: Array<{ method: string; url: string; body?: string }> = []
    const fetcher = (async (url: string, init: { method: string; body?: string }) => {
      seen.push({ method: init.method, url, body: init.body })
      if (init.method === 'GET') {
        return new Response(JSON.stringify([
          { number: 3, merged_at: null, body: 'a body' },
          { number: 2, merged_at: '2026-10-20T00:00:00Z', body: null },
        ]), { status: 200 })
      }
      return new Response('{}', { status: 200 })
    }) as unknown as typeof fetch
    const gh = githubApi('owner/repo', 'token', fetcher)
    expect(await gh.closedPulls(BRANCH)).toEqual([{ number: 3, merged: false, body: 'a body' }, { number: 2, merged: true, body: '' }])
    expect(seen[0]!.url).toContain('state=closed')
    expect(seen[0]!.url).toContain(encodeURIComponent(`owner:${BRANCH}`))
    await gh.updatePull(3, 'new body')
    expect(seen[1]).toMatchObject({ method: 'PATCH', url: 'https://api.github.com/repos/owner/repo/pulls/3', body: JSON.stringify({ body: 'new body' }) })
  })
})

describe('the harness job writes one repeat check per repeat for content-engine\'s repeat gate', () => {
  // A synthetic database: one repeat traced to a standard, one with nothing on the floor. No words of his.
  const W = '2026-11-02'
  const reading = readRepeats([
    { venture: 'publication', attribute: 'opening.plain_declarative', week: W, evidence: 2, lastAt: '2026-11-05T00:00:00.000Z' },
    { venture: 'publication', attribute: 'tone.no_hype', week: W, evidence: 2, lastAt: '2026-11-05T00:00:00.000Z' },
  ], W)
  function fakeDb(tables: { checks: boolean; runs: boolean }, opts: { written?: number } = {}) {
    const writes: Array<{ sql: string; params: unknown[] }> = []
    const db = {
      query: async (sql: string, params: unknown[] = [], o?: { write?: boolean }) => {
        if (o?.write) { writes.push({ sql, params }); return [{ n: opts.written ?? (JSON.parse(String(params[0])) as unknown[]).length }] }
        if (sql === REPEAT_TABLES_SQL) return [tables]
        if (sql === EVIDENCE_STANDARDS_SQL) return [{ venture: 'publication', attribute: 'opening.plain_declarative', standard_id: 's-1', layer: 'opening', standing: 'approved', how_to_check: 'synthetic check' }]
        if (sql === LAYER_STANDARDS_SQL) return []
        if (sql === GATE_RUNS_SQL) return [{ venture: 'publication', slug: 'tone.no_hype', mode: 'deterministic', verdict: 'pass', blocked: false, ran_at: '2026-11-03T00:00:00.000Z' }]
        throw new Error(`unexpected query: ${sql.slice(0, 40)}`)
      },
      close: async () => {},
    } as unknown as Db
    return { db, writes }
  }

  it('upserts each repeat on (venture, slug, week_start) and counts how each was linked and what the gate did', async () => {
    const { db, writes } = fakeDb({ checks: true, runs: true })
    const r = await recordRepeatChecks(db, reading, { write: true })
    expect(r.problems).toEqual([])
    expect(r.counts).toEqual({ repeat_checks_written: 2, repeat_checks_linked_evidence: 1, repeat_checks_linked_layer: 0, repeat_checks_linked_none: 1 })
    expect(writes).toHaveLength(1)
    expect(writes[0]!.sql).toContain('on conflict (venture, slug, week_start) do update')
    expect(JSON.parse(String(writes[0]!.params[0]))).toEqual([
      { venture: 'publication', slug: 'opening.plain_declarative', week_start: W, evidence_count: 2, standard_ids: ['s-1'], linked_by: 'evidence', how_to_check: 'synthetic check' },
      { venture: 'publication', slug: 'tone.no_hype', week_start: W, evidence_count: 2, standard_ids: [], linked_by: 'none', how_to_check: null },
    ])
    expect(r.gate?.byKey).toEqual({ 'publication:opening.plain_declarative': 'no_check', 'publication:tone.no_hype': 'passed_then_corrected' })
  })
  it('writes nothing on a dry run, and still counts the links and the gate', async () => {
    const { db, writes } = fakeDb({ checks: true, runs: true })
    const r = await recordRepeatChecks(readOnly(db), reading, { write: false })
    expect(writes).toEqual([])
    expect(r.problems).toEqual([])
    expect(r.counts).toMatchObject({ repeat_checks_written: 0, repeat_checks_linked_evidence: 1, repeat_checks_linked_none: 1 })
    expect(r.gate?.counts.passed_then_corrected).toBe(1)
  })
  it('fails a real run, writing nothing, when content-engine has not made the tables, and a dry run only counts it', async () => {
    const real = fakeDb({ checks: false, runs: false })
    const r = await recordRepeatChecks(real.db, reading, { write: true })
    expect(real.writes).toEqual([])
    expect(r.gate).toBeNull()
    expect(r.problems).toEqual([
      "harness: taste_repeat_checks is missing: apply content-engine's repeat checks migration",
      "harness: repeat_gate_runs is missing: apply content-engine's repeat checks migration",
    ])
    expect(r.counts.repeat_checks_linked_evidence).toBe(1)
    const empty = await recordRepeatChecks(fakeDb({ checks: false, runs: true }).db, readRepeats([], W), { write: true })
    expect(empty.problems).toHaveLength(1)
    const dry = await recordRepeatChecks(fakeDb({ checks: false, runs: false }).db, reading, { write: false })
    expect(dry.problems).toEqual([])
    expect(dry.counts).toMatchObject({ repeat_checks_table_missing: 1, repeat_gate_runs_missing: 1 })
  })
  it('fails the run when fewer rows were written than repeats, or a read breaks', async () => {
    const short = await recordRepeatChecks(fakeDb({ checks: true, runs: true }, { written: 1 }).db, reading, { write: true })
    expect(short.problems).toEqual(['harness: 1 repeat check(s) not written'])
    const broken = { query: async () => { throw new TypeError('synthetic') }, close: async () => {} } as unknown as Db
    expect((await recordRepeatChecks(broken, reading, { write: true })).problems).toEqual(['harness: repeat check tables unread (TypeError)'])
  })
})
