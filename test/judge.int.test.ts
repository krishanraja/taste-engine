import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import type { Db } from '../src/db.ts'
import { VENTURE_STUBS, judgementsMigration } from './stubs.ts'
import type { Llm } from '../src/llm.ts'
import { writeEvidence, type Evidence } from '../src/evidence.ts'
import { syncReports } from '../src/collect/sessionReports.ts'
import { explainPending } from '../src/explain/whys.ts'
import { extractSignals, SIGNAL_PROMPT_REV } from '../src/signal/extract.ts'
import { VOCAB_REV } from '../src/signal/vocab.ts'
import { whysSql } from '../src/distil/claims.ts'
import { reportedDislikes } from '../src/rejection/arrivals.ts'
import { JUDGE_REV, judgePending, readConflicts, type JudgeAnswer } from '../src/judge/judge.ts'
import { judgementsThere } from '../src/judge/held.ts'
import { SITTING_MAX, eligibleSql, propose, type Eligible } from '../src/publish/propose.ts'
import { readNorthStar } from '../src/score/northStar.ts'
import { buildExamSet, examCounts, scoreExam } from '../src/exam/exam.ts'

// The judge and everything that reads it, against a real Postgres with content-engine's real migrations and a stub in
// place of the model. Synthetic rows only: nothing here is anything Krish said or any real report. TASTE_MIGRATION is
// the list test/pipeline.int.test.ts takes (its header is the one list). The judge's own migration is not in that list
// yet, so it comes from judgementsMigration (test/stubs.ts): the real file once content-engine holds it, else the copy
// in test/fixtures. It works in its own database beside the one given (<name>_judge, made on first use): vitest runs
// test files at the same time, and the other database files drop schema public in theirs.
const url = process.env.TEST_DATABASE_URL
const migrations = (process.env.TASTE_MIGRATION ?? '').split(',').map(f => f.trim()).filter(Boolean)
if (process.env.REQUIRE_DB_TESTS && !(url && migrations.length)) {
  throw new Error('REQUIRE_DB_TESTS is set but TEST_DATABASE_URL or TASTE_MIGRATION is missing')
}
if (url && !/^postgres(ql)?:\/\/([^@/]*@)?(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
  throw new Error('TEST_DATABASE_URL must point at a local throwaway database')
}
const run = url && migrations.some(m => m.endsWith('_taste_signals.sql')) && migrations.some(m => m.endsWith('_engine_incidents.sql'))
  ? describe : describe.skip
const listed = migrations.filter(m => !m.endsWith('_taste_judgements.sql'))

async function ownDatabase(): Promise<string> {
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  try {
    const name = `${(await admin.query(`select current_database() as name`)).rows[0].name}_judge`
    const held = await admin.query('select 1 from pg_database where datname = $1', [name])
    if (!held.rowCount) await admin.query(`create database ${admin.escapeIdentifier(name)}`)
    const own = new URL(url!)
    own.pathname = `/${name}`
    return own.toString()
  } finally {
    await admin.end()
  }
}

// A fresh public schema with the given migrations, the tables other repositories own and a Db on it.
async function freshSchema(files: string[]): Promise<{ client: pg.Client; db: Db }> {
  const client = new pg.Client({ connectionString: await ownDatabase() })
  await client.connect()
  await client.query('drop schema public cascade; create schema public;')
  await client.query(`do $$ declare r text; begin
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      begin execute format('create role %I', r); exception when duplicate_object or unique_violation then null; end;
    end loop;
  end $$;`)
  await client.query('grant usage on schema public to service_role; alter default privileges in schema public grant all on tables to service_role;')
  await client.query(`
    create table public.mindmake_studio_learning_proposals (
      id uuid primary key default gen_random_uuid(), weekly_batch_id text not null, proposal_class text not null,
      assertion text not null, scope jsonb not null, evidence_event_ids uuid[] not null,
      independent_session_count integer not null check (independent_session_count > 0),
      independent_job_count integer not null, counterexamples jsonb not null default '[]',
      regression_cases jsonb not null, proposed_change jsonb not null,
      status text not null default 'proposed', decided_at timestamptz, decided_by text check (decided_by is null or decided_by = 'Krish'),
      created_at timestamptz not null default now());
    create table public.content_engine_runs (id uuid primary key default gen_random_uuid(), job text, trigger text, status text, reason text, counts jsonb, started_at timestamptz, finished_at timestamptz);
    create table public.content_ideas (id uuid primary key default gen_random_uuid(), published_at timestamptz, idea text, state text, created_at timestamptz default now(),
      meta jsonb not null default '{}', scheduled_for date, buried_at timestamptz);
    create table public.content_edit_events (actor text, action text, occurred_at timestamptz, subject_table text, subject_id text);
    ${VENTURE_STUBS}`)
  for (const file of files) await client.query(readFileSync(file, 'utf8'))
  const db: Db = {
    query: async <T,>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[],
    close: async () => {},
  }
  return { client, db }
}

const runId = '99999999-9999-9999-9999-999999999999'
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T12:00:00.000Z`

// What the stand-in reader says of each invented line, keyed by a word in it.
const ANSWERS: Record<string, Partial<JudgeAnswer>> = {
  'too busy': { verdict: 'disliked', part: 'the cover', disliked: 'too busy', why_his: 'because nobody reads it', about: 'a subject the reader made up' },
  'still wrong': { verdict: 'disliked', disliked: 'still wrong' },
  'never put a question mark': { verdict: 'instruction', part: 'the title', standing: 'lasting', stands_alone: true, sense: 'avoid', topic: 'question mark title',
    instruction: 'synthetic: never put a question mark in a title again' },
  'always put a question mark': { verdict: 'instruction', part: 'the title', standing: 'lasting', stands_alone: true, sense: 'do', topic: 'Question mark title',
    instruction: 'synthetic: always put a question mark in a title' },
  'three questions': { kind: 'way_of_working', verdict: 'instruction', standing: 'lasting', stands_alone: true, sense: 'avoid', topic: 'several questions',
    instruction: 'synthetic: stop asking me three questions at once' },
  'say what happens': { verdict: 'none', liked: 'say what happens', disliked: 'a phrase he never typed' },
  'the ending drags': { verdict: 'disliked', about: 'the closing section', about_kind: 'draft', disliked: 'the ending drags every single time' },
}
const reader = (seen: string[] = []): Llm => ({
  model: 'stub-reader',
  structured: async args => {
    const text = (args.content[0] as { text: string }).text
    seen.push(text)
    const key = Object.keys(ANSWERS).find(k => text.includes(k))
    const data: JudgeAnswer = {
      kind: 'taste', verdict: 'none', about: null, about_kind: null, part: null, liked: null, disliked: null, wanted: null,
      why_his: null, why_guess: null, standing: 'unknown', instruction: null, stands_alone: null, sense: null, topic: null, ...(key ? ANSWERS[key] : {}),
    }
    return { failure: null, model: 'stub-reader', data: data as never }
  },
})

const REPORTS = [
  { key: 'busy', body: 'synthetic: the cover is too busy because nobody reads it', polarity: 'dislikes', at: day(3),
    meta: { about: { kind: 'piece', ref: 'piece:synthetic-1', label: 'A synthetic carousel', part: 'The Cover' }, shown: 'A synthetic cover with four pictures', reader: 'synthetic founders' } },
  { key: 'wrong', body: 'synthetic: this is still wrong', polarity: 'dislikes', at: day(4), meta: {} },
  { key: 'yes', body: 'yes', polarity: 'likes', at: day(5), meta: { about: { kind: 'draft', label: 'A synthetic direction' } } },
  { key: 'never', body: 'synthetic: never put a question mark in a title again', polarity: 'dislikes', at: day(6), meta: {} },
  { key: 'always', body: 'synthetic: always put a question mark in a title', polarity: 'likes', at: day(8), meta: {} },
  { key: 'ask', body: 'synthetic: stop asking me three questions at once', polarity: 'dislikes', at: day(9), meta: {} },
] as const
const TITLE: Evidence = {
  source: 'title_verdicts', sourceRef: 'synthetic-title', occurredAt: day(2), attribution: 'krish_words', polarity: 'likes', lane: 'voice',
  layer: 'packaging', title: 'A synthetic title', excerpt: 'synthetic: say what happens', meta: {}, venture: 'publication',
}
// An excerpt longer than the ledger shows, from a source that proves no subject: the phrases he is quoted on sit in the
// part that was cut.
const LONG: Evidence = {
  source: 'feedback_hist', sourceRef: 'synthetic-long', occurredAt: day(1), attribution: 'krish_words', polarity: 'dislikes', lane: 'voice',
  layer: null, title: null, excerpt: `${'filler words here '.repeat(30)}and the closing section is weak, the ending drags every single time`, meta: {}, venture: 'publication',
}

run('before the judge\'s migration is applied', () => {
  let client: pg.Client
  let db: Db
  beforeAll(async () => { ({ client, db } = await freshSchema(listed)) }, 60_000)
  afterAll(async () => { await client?.end() })

  it('writes nothing, asks no model and fails nothing', async () => {
    await writeEvidence(db, [TITLE], runId)
    const seen: string[] = []
    expect(await judgementsThere(db)).toBe(false)
    expect(await judgePending(db, reader(seen), runId, { write: true })).toMatchObject({ missing: true, pending: 0, judged: 0, conflicts: 0 })
    expect(seen).toEqual([])
    expect(await readConflicts(db)).toEqual([])
  })

  it('leaves every reader counting his words as before', async () => {
    const whys: Llm = { model: 'stub', structured: async () => ({ failure: null, model: 'stub', data: { items: [] } as never }) }
    expect((await explainPending(db, whys, runId)).items).toBe(1)
    expect(await reportedDislikes(db)).toEqual([])
    expect(await db.query(eligibleSql(false))).toEqual([])
    expect(await propose(db, new Date(day(10)), false)).toMatchObject({ eligible: 0, conflicts: 0, shared: 0, sitting: 0 })
    expect(await readNorthStar(db, new Date(day(10)))).toMatchObject({ north_star_no_reading: 1 })
  })
})

run('the judge, on a real database', () => {
  let client: pg.Client
  let db: Db
  const id: Record<string, string> = {}
  beforeAll(async () => { ({ client, db } = await freshSchema([...listed, judgementsMigration(listed)])) }, 60_000)
  afterAll(async () => { await client?.end() })

  const judgement = async (key: string) => (await client.query(
    `select about_kind, about_ref, about_label, about_part, about_origin, shown, reader, verdict, liked, disliked, wanted, why, why_origin,
            kind, standing, grade, in_force, instruction, scope, model, struck_at is not null as struck
     from taste_judgements where evidence_id = $1 and superseded_at is null`, [id[key]])).rows[0]

  it('files the reports and the rows it will judge', async () => {
    for (const [i, r] of REPORTS.entries()) {
      await client.query(
        `insert into taste_reports (kind, body, said_where, said_at, lane, polarity, session_ref, repository, surface, emitter_id, client_report_id, venture, meta)
         values ('krish_words', $1, 'a synthetic session', $2, 'production', $3, 'synthetic-session', 'krishanraja/content-engine', 'cloud', 'synthetic-emitter', $4, 'publication', $5)`,
        [r.body, r.at, r.polarity, `synthetic-report-${String(i).padStart(4, '0')}`, JSON.stringify(r.meta)])
    }
    expect(await syncReports(db, runId, { write: true })).toMatchObject({ read: 6, words: 6 })
    await writeEvidence(db, [TITLE, LONG], runId)
    for (const r of REPORTS) {
      id[r.key] = (await client.query(`select id::text from taste_evidence where source = 'session_report' and excerpt = $1`, [r.body])).rows[0].id
    }
    id.title = (await client.query(`select id::text from taste_evidence where source_ref = 'synthetic-title'`)).rows[0].id
    id.long = (await client.query(`select id::text from taste_evidence where source_ref = 'synthetic-long'`)).rows[0].id
  })

  it('settles what the fixed rules can with no model, and leaves the rest waiting', async () => {
    expect(await judgePending(db, null, runId, { write: true })).toMatchObject({ pending: 8, byRule: 1, asked: 0, waiting: 7, judged: 1, setAside: 1 })
    expect(await judgement('yes')).toMatchObject({ verdict: 'approval', kind: 'no_content', grade: 'set_aside', about_label: 'A synthetic direction',
      about_origin: 'session', in_force: false, model: null })
  })

  it('reads each remaining row once and writes what it was about, what he thought and why', async () => {
    const seen: string[] = []
    const r = await judgePending(db, reader(seen), runId, { write: true })
    expect(r).toMatchObject({ pending: 7, byRule: 0, asked: 7, failed: 0, judged: 7, anchored: 2, partial: 3, unanchored: 1, setAside: 1, inForce: 2, refused: 0, conflicts: 1 })
    // A phrase he never typed, and nothing else: the subject the reader made up for a row whose session had named it is not even read.
    expect(r.phrasesDropped).toBe(1)
    expect(seen).toHaveLength(7)
    expect(seen.find(t => t.includes('too busy'))).toContain('What it was about (given): A synthetic carousel (cover)')

    // The session said what it was about: anchored, with his phrases and his reason exactly.
    expect(await judgement('busy')).toMatchObject({
      about_kind: 'piece', about_ref: 'piece:synthetic-1', about_label: 'A synthetic carousel', about_part: 'cover', about_origin: 'session',
      shown: 'A synthetic cover with four pictures', reader: 'synthetic founders', verdict: 'disliked', disliked: 'too busy',
      why: 'because nobody reads it', why_origin: 'krish', kind: 'taste', grade: 'anchored', in_force: false, model: 'stub-reader',
    })
    // No subject from anyone: held.
    expect(await judgement('wrong')).toMatchObject({ about_label: null, about_origin: 'none', verdict: 'disliked', disliked: 'still wrong', grade: 'unanchored' })
    // The source proves the subject, and records the verdict the reader did not find in his words.
    expect(await judgement('title')).toMatchObject({ about_kind: 'title', about_label: 'A synthetic title', about_origin: 'source', verdict: 'liked',
      liked: 'say what happens', disliked: null, grade: 'anchored' })
    // A subject quoted from the part of his words the excerpt cut: his words, so it stands, as the reader's guess.
    expect(await judgement('long')).toMatchObject({ about_origin: 'model_guess', about_label: 'the closing section', about_kind: 'draft',
      disliked: 'the ending drags every single time', grade: 'partial' })
    // How he wants to be worked with is set aside as taste, and never in force.
    expect(await judgement('ask')).toMatchObject({ kind: 'way_of_working', grade: 'set_aside', in_force: false })
  })

  it('puts a lasting instruction in force in his exact words the same day, where makers read it', async () => {
    expect(await judgement('never')).toMatchObject({ verdict: 'instruction', standing: 'lasting', grade: 'partial', in_force: true,
      instruction: 'synthetic: never put a question mark in a title again', about_part: 'title',
      scope: { venture: 'publication', sense: 'avoid', topic: 'question mark title' } })
    const live = (await client.query(`select venture, instruction, about_part, said_where from taste_in_force order by said_at`)).rows
    expect(live).toEqual([
      { venture: 'publication', instruction: 'synthetic: never put a question mark in a title again', about_part: 'title', said_where: 'a synthetic session' },
      { venture: 'publication', instruction: 'synthetic: always put a question mark in a title', about_part: 'title', said_where: 'a synthetic session' },
    ])
  })

  it('leaves two instructions that contradict both in force, and counts the pair', async () => {
    const pairs = await readConflicts(db)
    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ venture: 'publication', older: { evidence_id: id.never, sense: 'avoid' }, newer: { evidence_id: id.always, sense: 'do' } })
    expect((await client.query(`select count(*)::int as n from taste_in_force`)).rows[0].n).toBe(2)
  })

  it('says how much of what he said can be used', async () => {
    expect((await client.query(`select his_words, judged, anchored, partial, unanchored, set_aside, in_force from taste_judgement_health where venture = 'publication'`)).rows)
      .toEqual([{ his_words: 8, judged: 8, anchored: 2, partial: 3, unanchored: 1, set_aside: 2, in_force: 2 }])
  })

  it('judges nothing twice', async () => {
    const seen: string[] = []
    expect(await judgePending(db, reader(seen), runId, { write: true })).toMatchObject({ pending: 0, judged: 0, conflicts: 1 })
    expect(seen).toEqual([])
  })

  it('never lets a phrase that is not his words into the table', async () => {
    await expect(client.query(`update taste_judgements set disliked = 'words he never typed' where evidence_id = $1`, [id.busy]))
      .rejects.toThrow(/must be his words verbatim/)
  })

  it('stops counting a held row: it is not explained, read for signals, cited by a claim or filed on the floor', async () => {
    const shown: string[] = []
    const whys: Llm = { model: 'stub', structured: async args => {
      shown.push((args.content[0] as { text: string }).text)
      return { failure: null, model: 'stub', data: { items: [0, 1, 2, 3, 4].map(ref => ({ ref, whys: [
        { statement: `A synthetic reason number ${ref} for the test.`, kind: 'form', layer: 'packaging', origin: 'model_guess' }] })) } as never }
    } }
    // Five of the eight count: the bare yes, the line with no subject and the way-of-working line are held.
    expect(await explainPending(db, whys, runId)).toMatchObject({ items: 5, whys: 5 })
    expect(shown.join('\n')).not.toMatch(/still wrong|three questions|Krish said: yes/)
    expect((await db.query<{ evidence_id: string }>(whysSql(true), ['publication'])).map(w => w.evidence_id).sort())
      .toEqual([id.busy, id.never, id.always, id.title, id.long].sort())

    // The floor reads his reported dislikes whole, so a held report's record stops standing.
    expect((await reportedDislikes(db)).map(e => e.excerpt)).toEqual([REPORTS[0].body, REPORTS[3].body])
  })

  it('holds the signals of a held row, keeps a way-of-working row\'s workflow signals, and puts back what is no longer held', async () => {
    const signal = (key: string, attribute: string, kind: string, fp: string) => client.query(
      `insert into taste_signals (evidence_id, dimension, kind, attribute, polarity, strength, origin, fingerprint, vocab_rev, prompt_rev, model)
       values ($1, split_part($2, '.', 1), $3, $2, 'dislikes', 2, 'model_guess', $4, $5, $6, 'stub')`, [id[key], attribute, kind, fp, VOCAB_REV, SIGNAL_PROMPT_REV])
    await signal('wrong', 'tone.no_hype', 'form', 'a'.repeat(16))
    await signal('ask', 'tone.no_hype', 'form', 'b'.repeat(16))
    await signal('ask', 'workflow.one_question_at_a_time', 'workflow', 'c'.repeat(16))
    await client.query(`insert into taste_signal_reads (evidence_id, prompt_rev) values ($1, $3), ($2, $3)`, [id.wrong, id.ask, SIGNAL_PROMPT_REV])
    const read: string[] = []
    const none: Llm = { model: 'stub', structured: async args => { read.push((args.content[0] as { text: string }).text); return { failure: null, model: 'stub', data: { items: [] } as never } } }
    expect(await extractSignals(db, none, runId, { write: true })).toMatchObject({ held: 2, restored: 0, items: 5 })
    expect(read.join('\n')).not.toMatch(/still wrong|Krish said: yes/)
    const standing = async () => (await client.query(
      `select e.excerpt, s.attribute from taste_signals s join taste_evidence e on e.id = s.evidence_id where s.superseded_at is null order by 1, 2`)).rows
    expect(await standing()).toEqual([{ excerpt: REPORTS[5].body, attribute: 'workflow.one_question_at_a_time' }])

    // A later judgement that no longer holds the row puts its signals back.
    await client.query(`update taste_judgements set superseded_at = now() where evidence_id = $1`, [id.wrong])
    expect(await extractSignals(db, none, runId, { write: true })).toMatchObject({ held: 0, restored: 1 })
    expect(await standing()).toEqual([
      { excerpt: REPORTS[5].body, attribute: 'workflow.one_question_at_a_time' }, { excerpt: REPORTS[1].body, attribute: 'tone.no_hype' }])
    await client.query(`update taste_judgements set superseded_at = null where evidence_id = $1`, [id.wrong])
  })

  it('counts only what is not held toward the three a claim needs', async () => {
    const claim = async (fingerprint: string, statement: string, keys: string[]) => client.query(
      `insert into taste_claims (fingerprint, lane, layer, kind, statement, why, means, evidence_ids, flip_rule, venture)
       values ($1, 'production', 'packaging', 'form', $2, 'A synthetic why for it.', 'Do the synthetic thing.', $3::uuid[], 'If the test says otherwise.', 'publication')`,
      [fingerprint, statement, keys.map(k => id[k])])
    await claim('d1d1d1d1d1d1d1d1', 'A synthetic claim resting on a held row.', ['busy', 'title', 'wrong'])
    await claim('d2d2d2d2d2d2d2d2', 'A synthetic claim resting on three rows that count.', ['busy', 'title', 'never'])
    const rows = await db.query<Eligible>(eligibleSql(true))
    expect(rows.map(r => [r.fingerprint, r.support_n, Number(r.counted)]).sort()).toEqual([['d1d1d1d1d1d1d1d1', 3, 2], ['d2d2d2d2d2d2d2d2', 3, 3]])
    expect(await propose(db, new Date(day(10)), false)).toMatchObject({ eligible: 1 })
  })

  it('carries his strike to a row judged again under a new revision, and never brings a struck instruction back', async () => {
    await client.query(`update taste_judgements set struck_at = now(), struck_note = 'synthetic strike' where evidence_id = $1`, [id.always])
    expect(await readConflicts(db)).toEqual([])
    // A new revision: every row is judged again.
    await client.query(`update taste_judgements set rev = 'judge-v0 words-old'`)
    const r = await judgePending(db, reader(), runId, { write: true })
    expect(r).toMatchObject({ pending: 8, byRule: 1, asked: 7, judged: 8, conflicts: 0 })
    expect((await client.query(`select rev, count(*)::int as n, count(*) filter (where superseded_at is null)::int as current from taste_judgements group by rev order by rev`)).rows)
      .toEqual([{ rev: 'judge-v0 words-old', n: 8, current: 0 }, { rev: JUDGE_REV, n: 8, current: 8 }])
    expect(await judgement('always')).toMatchObject({ in_force: true, struck: true })
    expect((await client.query(`select instruction from taste_in_force`)).rows).toEqual([{ instruction: 'synthetic: never put a question mark in a title again' }])
    await expect(client.query(`update taste_judgements set struck_at = null where evidence_id = $1`, [id.always])).rejects.toThrow(/a strike is never removed/)
  })

  it('stops holding his phrases the run his evidence is withdrawn, keeps his strike, and judges a row again when it stands again', async () => {
    const all = async () => (await client.query(`select count(*)::int as n from taste_judgements`)).rows[0].n as number
    const holding = async (phrase: string) => (await client.query(`select count(*)::int as n from taste_judgements j where j::text like $1`, [`%${phrase}%`])).rows[0].n as number
    const ofRow = async (key: string) => (await client.query(
      `select struck_at is not null as struck, in_force, grade,
              coalesce(about_ref, about_label, about_part, shown, reader, liked, disliked, wanted, why, instruction) is null as emptied
       from taste_judgements where evidence_id = $1 order by created_at`, [id[key]])).rows
    // Nothing withdrawn: nothing is cleared, and a struck row whose evidence stands is left exactly as it is.
    expect(await judgePending(db, reader(), runId, { write: true })).toMatchObject({ withdrawn: 0, strikesKept: 0, pending: 0 })
    expect(await all()).toBe(16)
    expect(await ofRow('always')).toEqual([{ struck: true, in_force: true, grade: 'partial', emptied: false }, { struck: true, in_force: true, grade: 'partial', emptied: false }])
    expect([await holding('too busy'), await holding('always put a question mark')]).toEqual([2, 2])

    // He takes two answers back: one judged twice (two revisions), and the instruction he struck.
    await client.query(`update taste_evidence set withdrawn_at = now() where id = any($1::uuid[])`, [[id.busy, id.always]])
    // A dry run counts and writes nothing.
    expect(await judgePending(db, reader(), runId, { write: false })).toMatchObject({ withdrawn: 4, strikesKept: 2 })
    expect(await all()).toBe(16)
    // The run: the two rows he never struck are deleted; the two he struck are emptied and keep the strike.
    expect(await judgePending(db, reader(), runId, { write: true })).toMatchObject({ withdrawn: 4, strikesKept: 2, pending: 0, judged: 0 })
    expect(await all()).toBe(14)
    expect(await ofRow('busy')).toEqual([])
    expect(await ofRow('always')).toEqual([{ struck: true, in_force: false, grade: 'set_aside', emptied: true }, { struck: true, in_force: false, grade: 'set_aside', emptied: true }])
    expect([await holding('too busy'), await holding('nobody reads it'), await holding('A synthetic cover'), await holding('always put a question mark')]).toEqual([0, 0, 0, 0])
    // Every other row is untouched.
    expect(await judgement('never')).toMatchObject({ in_force: true, instruction: 'synthetic: never put a question mark in a title again', struck: false })
    expect(await judgement('wrong')).toMatchObject({ disliked: 'still wrong', grade: 'unanchored' })
    // A second run clears nothing more.
    expect(await judgePending(db, reader(), runId, { write: true })).toMatchObject({ withdrawn: 0, strikesKept: 0 })
    expect(await all()).toBe(14)

    // The evidence stands again (he gave the answer back as it was): the deleted judgement is made again, and the
    // instruction he struck does not come back into force.
    await client.query(`update taste_evidence set withdrawn_at = null where id = any($1::uuid[])`, [[id.busy, id.always]])
    expect(await judgePending(db, reader(), runId, { write: true })).toMatchObject({ withdrawn: 0, pending: 1, asked: 1, judged: 1, anchored: 1 })
    expect(await judgement('busy')).toMatchObject({ about_label: 'A synthetic carousel', disliked: 'too busy', why: 'because nobody reads it', grade: 'anchored' })
    expect((await ofRow('always')).every(r => r.struck && !r.in_force)).toBe(true)
    expect((await client.query(`select instruction from taste_in_force`)).rows).toEqual([{ instruction: 'synthetic: never put a question mark in a title again' }])
  })
})

run('one sitting, and nothing asked twice', () => {
  let client: pg.Client
  let db: Db
  beforeAll(async () => { ({ client, db } = await freshSchema([...listed, judgementsMigration(listed)])) }, 60_000)
  afterAll(async () => { await client?.end() })

  const now = new Date('2026-12-30T12:00:00Z')
  const BATCH = 'taste-sitting-2026-12-28'
  const words = (venture: string, n: number, text = `synthetic: plain words please, number ${n}`): Evidence => ({
    source: 'session_report', sourceRef: `report:synthetic-${venture}-${n}`, occurredAt: day(n), attribution: 'krish_words', polarity: 'likes',
    lane: 'voice', layer: null, title: `A synthetic piece ${n}`, excerpt: text, meta: { said_where: 'a synthetic session' }, venture,
  })
  const ids = async (venture: string) => (await client.query(`select id::text from taste_evidence where venture = $1 order by occurred_at`, [venture])).rows.map(r => r.id as string)
  const claim = async (fingerprint: string, statement: string, evidence: string[], venture = 'publication') => (await client.query(
    `insert into taste_claims (fingerprint, lane, layer, kind, statement, why, means, evidence_ids, flip_rule, venture)
     values ($1, 'voice', 'tone', 'form', $2, 'A synthetic why for it.', 'Do the synthetic thing.', $3::uuid[], 'If the test says otherwise.', $4) returning id::text`,
    [fingerprint, statement, evidence, venture])).rows[0].id as string
  const proposal = async (over: { batch?: string; statement: string; status?: string; scope?: object; created?: string }) => (await client.query(
    `insert into mindmake_studio_learning_proposals (weekly_batch_id, proposal_class, assertion, scope, evidence_event_ids, independent_session_count,
       independent_job_count, regression_cases, proposed_change, status, decided_at, decided_by, created_at)
     values ($1, 'taste', $2, $3, '{}', 1, 0, '[]', $4, $5, case when $5 <> 'proposed' then now() end, case when $5 <> 'proposed' then 'Krish' end, $6)
     returning id::text`,
    [over.batch ?? 'taste-2026-10-05', over.statement, JSON.stringify(over.scope ?? { source: 'taste_ledger', venture: 'publication' }),
      JSON.stringify({ statement: over.statement }), over.status ?? 'proposed', over.created ?? '2026-10-05T09:00:00Z'])).rows[0].id as string
  const open = async () => (await client.query(
    `select assertion, weekly_batch_id as batch, scope->>'carried_from' as carried_from, scope->>'source' as source, scope->>'venture' as venture
     from mindmake_studio_learning_proposals where status = 'proposed' order by created_at, assertion`)).rows

  it('never asks again what is open or was decided, whatever its age or wording\'s case', async () => {
    await writeEvidence(db, [1, 2, 3, 4].map(n => words('publication', n)), runId)
    const ev = await ids('publication')
    // Rejected long ago, in other capitals and punctuation, under another fingerprint.
    await proposal({ statement: 'A synthetic rule: he ALREADY turned this down!', status: 'rejected', created: '2026-03-01T09:00:00Z' })
    await claim('e1e1e1e1e1e1e1e1', 'a synthetic rule, he already turned this down', ev.slice(0, 3))
    // Open since October, the same words.
    await proposal({ statement: 'A synthetic rule that is still waiting.' })
    await claim('e2e2e2e2e2e2e2e2', 'A synthetic rule that is still waiting.', ev.slice(0, 3))
    // Never asked.
    const fresh = await claim('e3e3e3e3e3e3e3e3', 'A synthetic rule he has never been asked.', ev.slice(1, 4))
    const rows = await db.query<Eligible>(eligibleSql(true))
    expect(rows.map(r => r.id)).toEqual([fresh])
  })

  it('moves what is still waiting into this week\'s sitting without filing it again, then adds what is new', async () => {
    const before = (await client.query(`select count(*)::int as n from mindmake_studio_learning_proposals`)).rows[0].n
    const r = await propose(db, now, true, [])
    expect(r).toMatchObject({ carried: 1, proposed: 1, eligible: 1, already_this_week: 0, sitting: 2 })
    expect((await client.query(`select count(*)::int as n from mindmake_studio_learning_proposals`)).rows[0].n).toBe(before + 1)
    expect(await open()).toEqual([
      { assertion: 'A synthetic rule that is still waiting.', batch: BATCH, carried_from: 'taste-2026-10-05', source: 'taste_ledger', venture: 'publication' },
      { assertion: 'A synthetic rule he has never been asked.', batch: BATCH, carried_from: null, source: 'taste_ledger', venture: 'publication' },
    ])
    // The new one says what it rests on by id, day and the subject its session named, never by his words.
    const [{ proposed_change: change }] = (await client.query(
      `select proposed_change from mindmake_studio_learning_proposals where assertion = 'A synthetic rule he has never been asked.'`)).rows
    expect(change.rests_on).toHaveLength(3)
    expect(JSON.stringify(change)).not.toContain('plain words please')
    // A second run the same week asks nothing more and moves nothing.
    expect(await propose(db, now, true, [])).toMatchObject({ carried: 0, proposed: 0, already_this_week: 2, sitting: 2 })
  })

  it('holds at most twelve questions, the oldest waiting first, and leaves a paused venture\'s where they are', async () => {
    for (let i = 0; i < 14; i++) {
      await proposal({ statement: `A synthetic waiting rule number ${String(i).padStart(2, '0')}.`, created: `2026-11-${String(i + 1).padStart(2, '0')}T09:00:00Z` })
    }
    // The same question filed twice: one place in the sitting, not two.
    await proposal({ statement: 'A synthetic waiting rule number 00.', created: '2026-11-20T09:00:00Z' })
    await proposal({ statement: 'A synthetic rule for a paused venture.', scope: { source: 'taste_ledger', venture: 'heartside' }, created: '2026-09-01T09:00:00Z' })
    const r = await propose(db, now, true, ['heartside'])
    expect(r).toMatchObject({ already_this_week: 2, carried: SITTING_MAX - 2, proposed: 0, sitting: SITTING_MAX })
    const rows = await open()
    expect(rows.filter(x => x.batch === BATCH)).toHaveLength(SITTING_MAX)
    expect(rows.find(x => x.venture === 'heartside')).toMatchObject({ batch: 'taste-2026-10-05', carried_from: null })
    // The ten that have waited longest went in, the question filed twice once (its newer row); the older copy of it and
    // the newest four wait where they are.
    expect(rows.filter(x => x.batch !== BATCH && x.venture !== 'heartside').map(x => x.assertion).sort()).toEqual([
      'A synthetic waiting rule number 00.', 'A synthetic waiting rule number 10.', 'A synthetic waiting rule number 11.',
      'A synthetic waiting rule number 12.', 'A synthetic waiting rule number 13.'])
    expect(rows.filter(x => x.assertion === 'A synthetic waiting rule number 00.').map(x => x.batch).sort()).toEqual([BATCH, 'taste-2026-10-05'].sort())
  })

  it('asks him once about two instructions that contradict, and once about a taste test stated in three ventures', async () => {
    // A new week, with room.
    const next = new Date('2027-01-06T12:00:00Z')
    await client.query(`update mindmake_studio_learning_proposals set status = 'approved', decided_at = now(), decided_by = 'Krish' where status = 'proposed'`)
    // Two in-force instructions for Mindmake that pull opposite ways.
    await writeEvidence(db, [words('mindmake', 11, 'synthetic: never open on a statistic'), words('mindmake', 12, 'synthetic: always open on a statistic'),
      words('mindmake', 13), words('heartside', 14), words('full_time', 15)], runId)
    const mm = await ids('mindmake')
    const inForce = (evidence: string, sense: string, instruction: string) => client.query(
      `insert into taste_judgements (evidence_id, venture, rev, about_kind, about_part, about_origin, verdict, kind, standing, grade, in_force, instruction, scope)
       values ($1, 'mindmake', $2, null, 'opening', 'none', 'instruction', 'taste', 'lasting', 'partial', true, $3, $4)`,
      [evidence, JUDGE_REV, instruction, JSON.stringify({ venture: 'mindmake', sense, topic: 'opening statistic' })])
    await inForce(mm[0]!, 'avoid', 'synthetic: never open on a statistic')
    await inForce(mm[1]!, 'do', 'synthetic: always open on a statistic')
    // The same tag in his own words in three ventures (and in a fourth only as the model's guess, which never counts).
    const tag = (evidence: string, origin: string, span: string | null, fp: string) => client.query(
      `insert into taste_signals (evidence_id, dimension, kind, attribute, polarity, strength, span, origin, fingerprint, vocab_rev, prompt_rev, model)
       values ($1, 'tone', 'form', 'tone.plain_words', 'likes', 2, $2, $3, $4, $5, $6, 'stub')`, [evidence, span, origin, fp, VOCAB_REV, SIGNAL_PROMPT_REV])
    const [pub] = await ids('publication'); const [heart] = await ids('heartside'); const [full] = await ids('full_time')
    await tag(pub!, 'krish', 'plain words please', '1'.repeat(16))
    await tag(mm[2]!, 'krish', 'plain words please', '2'.repeat(16))
    await tag(heart!, 'krish', 'plain words please', '3'.repeat(16))
    await tag(full!, 'model_guess', null, '4'.repeat(16))

    const r = await propose(db, next, true, [])
    expect(r).toMatchObject({ conflicts: 1, conflicts_asked: 1, shared: 1, shared_asked: 1, carried: 0 })
    const asked = (await client.query(
      `select assertion, scope, proposed_change, cardinality(evidence_event_ids) as evidence, weekly_batch_id as batch
       from mindmake_studio_learning_proposals where status = 'proposed' and not scope ? 'claim_id' order by scope->>'source'`)).rows
    expect(asked).toHaveLength(2)
    const [conflict, shared] = asked
    expect(conflict).toMatchObject({ batch: 'taste-sitting-2027-01-04', evidence: 2, scope: { source: 'taste_in_force_conflict', venture: 'mindmake' } })
    expect(conflict.assertion).toBe('Two standing instructions of yours for Mindmake about opening pull opposite ways. On 2026-11-11 you said: '
      + '"synthetic: never open on a statistic". On 2026-11-12 you said: "synthetic: always open on a statistic". Both stay in force until you strike one. '
      + 'Strike the one that no longer holds, then approve this. Reject it if both hold.')
    // One rule for every venture, in the vocabulary's own words, and each venture's own rules untouched.
    expect(shared).toMatchObject({ batch: 'taste-sitting-2027-01-04', evidence: 3,
      scope: { source: 'taste_ledger', venture: 'shared', attribute: 'tone.plain_words', polarity: 'likes', shared_from: ['heartside', 'mindmake', 'publication'] } })
    expect(shared.assertion).toBe('In every venture, on tone: plain words, no jargon or shorthand. (You have said this in 3 ventures: Heartside, Mindmake, Make Your Mind Up.)')
    expect(shared.proposed_change).toMatchObject({ kind: 'shared', statement: 'In every venture, on tone: plain words, no jargon or shorthand.' })
    expect((await client.query(`select count(*)::int as n from taste_claims where venture = 'shared'`)).rows[0].n).toBe(0)
    // Both stay in force: the engine strikes nothing.
    expect((await client.query(`select count(*)::int as n from taste_in_force where venture = 'mindmake'`)).rows[0].n).toBe(2)

    // Asked once: not again this week, and not again after he answers.
    expect(await propose(db, next, true, [])).toMatchObject({ conflicts: 1, conflicts_asked: 0, shared: 1, shared_asked: 0 })
    await client.query(`update mindmake_studio_learning_proposals set status = 'rejected', decided_at = now(), decided_by = 'Krish' where status = 'proposed'`)
    expect(await propose(db, new Date('2027-02-10T12:00:00Z'), true, [])).toMatchObject({ conflicts_asked: 0, shared_asked: 0, carried: 0, proposed: 0 })
  })
})

run('the exam, on a real database', () => {
  let client: pg.Client
  let db: Db
  beforeAll(async () => { ({ client, db } = await freshSchema(listed)) }, 60_000)
  afterAll(async () => { await client?.end() })

  it('builds the same set from what he has decided, oldest first, with his verdicts for scoring only', async () => {
    const decided = (statement: string, status: string, at: string, scope: object = { source: 'taste_ledger', venture: 'publication' }) => client.query(
      `insert into mindmake_studio_learning_proposals (weekly_batch_id, proposal_class, assertion, scope, evidence_event_ids, independent_session_count,
         independent_job_count, regression_cases, proposed_change, status, decided_at, decided_by)
       values ('t', 'taste', $1, $2, '{}', 1, 0, '[]', $3, $4, case when $4 <> 'proposed' then $5::timestamptz end, case when $4 <> 'proposed' then 'Krish' end)`,
      [`${statement} (In his words: "synthetic words")`, JSON.stringify(scope), JSON.stringify({ statement }), status, at])
    await decided('A synthetic rule he approved.', 'approved', day(2))
    await decided('A synthetic rule he turned down.', 'rejected', day(1))
    await decided('A synthetic rule he reworded.', 'corrected', day(3))
    await decided('A synthetic rule still waiting.', 'proposed', day(4))
    await decided('A synthetic question about two instructions.', 'approved', day(5), { source: 'taste_in_force_conflict', venture: 'publication' })
    await writeEvidence(db, [
      { ...TITLE, sourceRef: 'synthetic-picked', title: 'A synthetic title he picked', occurredAt: day(6) },
      { ...TITLE, sourceRef: 'synthetic-dropped', title: 'A synthetic title he turned down', polarity: 'dislikes', attribution: 'krish_action', excerpt: null, occurredAt: day(7) },
    ], runId)
    const set = await buildExamSet(db)
    expect(set.map(i => [i.kind, i.shown, i.verdict])).toEqual([
      ['proposal', 'A synthetic rule he turned down.', 'turned_down'],
      ['proposal', 'A synthetic rule he approved.', 'kept'],
      ['proposal', 'A synthetic rule he reworded.', 'kept'],
      ['title', 'A synthetic title he picked', 'kept'],
      ['title', 'A synthetic title he turned down', 'turned_down'],
    ])
    // His words are never part of what is shown.
    expect(JSON.stringify(set)).not.toContain('synthetic words')
    expect(examCounts(await buildExamSet(db))).toEqual(examCounts(set))
    expect(examCounts(set)).toMatchObject({ exam_items: 5, exam_proposals: 3, exam_titles: 2, exam_rejections: 0, exam_kept: 3, exam_turned_down: 2 })

    const seen: string[] = []
    const llm: Llm = { model: 'stub', structured: async args => {
      seen.push((args.content[0] as { text: string }).text)
      return { failure: null, model: 'stub', data: { verdict: 'kept', reason: 'A synthetic reason.' } as never }
    } }
    expect(await scoreExam(db, llm, set)).toMatchObject({ asked: 5, right: 3, failed: 0, pct: 60, passed: null })
    expect(seen).toHaveLength(5)
  })
})

// Context recovered later for reports that were filed with no subject: a subject matched to the conversation he said it
// in, or only the title of that session and the titles of the work it made. Synthetic rows only.
run('context recovered for reports filed with no subject, on a real database', () => {
  let client: pg.Client
  let db: Db
  const id: Record<string, string> = {}
  beforeAll(async () => { ({ client, db } = await freshSchema([...listed, judgementsMigration(listed)])) }, 60_000)
  afterAll(async () => { await client?.end() })

  const RECOVERED = [
    { key: 'exact', body: 'synthetic: this one is too busy', at: day(3),
      meta: { about: { kind: 'piece', label: 'A synthetic carousel', part: 'cover', origin: 'transcript' }, shown: 'A synthetic reply about a cover',
        recovered: { from: 'archive', at: '2026-12-30' } } },
    { key: 'title', body: 'synthetic: this is still wrong', at: day(4),
      meta: { session_title: 'Synthetic carousel cover, second pass', recovered: { from: 'session_title', at: '2026-12-30' } } },
    { key: 'work', body: 'synthetic: that part drags every time', at: day(5),
      meta: { session_work: ['Redraw the synthetic closing card', 'Tidy a synthetic file'], recovered: { from: 'session_work', at: '2026-12-30' } } },
    { key: 'unnamed', body: 'synthetic: it feels flat to me', at: day(6),
      meta: { session_title: 'Synthetic carousel cover, second pass', recovered: { from: 'session_title', at: '2026-12-30' } } },
    { key: 'invented', body: 'synthetic: it looks cheap to me', at: day(7),
      meta: { session_title: 'Synthetic carousel cover, second pass', recovered: { from: 'session_title', at: '2026-12-30' } } },
  ] as const
  const SAYS: Record<string, Partial<JudgeAnswer>> = {
    'too busy': { verdict: 'disliked', disliked: 'too busy', about: 'a subject the reader made up' },
    'still wrong': { verdict: 'disliked', disliked: 'still wrong', about: 'the synthetic carousel cover', about_kind: 'piece' },
    'drags every time': { verdict: 'disliked', disliked: 'drags every time', about: 'the closing card', about_kind: 'asset' },
    'feels flat': { verdict: 'disliked', disliked: 'feels flat' },
    'looks cheap': { verdict: 'disliked', disliked: 'looks cheap', about: 'the launch video', about_kind: 'piece' },
  }
  const seen: string[] = []
  const llm: Llm = { model: 'stub-reader', structured: async args => {
    const text = (args.content[0] as { text: string }).text
    seen.push(text)
    const data: JudgeAnswer = {
      kind: 'taste', verdict: 'none', about: null, about_kind: null, part: null, liked: null, disliked: null, wanted: null,
      why_his: null, why_guess: null, standing: 'unknown', instruction: null, stands_alone: null, sense: null, topic: null,
      ...SAYS[Object.keys(SAYS).find(k => text.includes(k))!],
    }
    return { failure: null, model: 'stub-reader', data: data as never }
  } }
  const judgement = async (key: string) => (await client.query(
    `select about_kind, about_ref, about_label, about_origin, shown, verdict, disliked, grade from taste_judgements
     where evidence_id = $1 and superseded_at is null`, [id[key]])).rows[0]

  it('files the reports, whose words stay as they were sent', async () => {
    for (const [i, r] of RECOVERED.entries()) {
      await client.query(
        `insert into taste_reports (kind, body, said_where, said_at, lane, polarity, session_ref, repository, surface, emitter_id, client_report_id, venture, meta)
         values ('krish_words', $1, 'a synthetic session', $2, 'production', 'dislikes', 'synthetic-session', 'krishanraja/content-engine', 'cloud', 'synthetic-emitter', $3, 'publication', $4)`,
        [r.body, r.at, `synthetic-recovered-${String(i).padStart(4, '0')}`, JSON.stringify(r.meta)])
    }
    expect(await syncReports(db, runId, { write: true })).toMatchObject({ read: 5, words: 5 })
    for (const r of RECOVERED) {
      id[r.key] = (await client.query(`select id::text from taste_evidence where source = 'session_report' and excerpt = $1`, [r.body])).rows[0].id
    }
  })

  it('anchors a subject matched to the conversation, and takes one named from a title or the work only as a guess', async () => {
    const r = await judgePending(db, llm, runId, { write: true })
    expect(r).toMatchObject({ pending: 5, byRule: 0, asked: 5, failed: 0, judged: 5, anchored: 1, partial: 2, unanchored: 2, setAside: 0, refused: 0 })
    // Only the subject neither his words nor the title hold is dropped. The one made up beside a given subject is not read.
    expect(r.phrasesDropped).toBe(1)
    expect(await judgement('exact')).toMatchObject({ about_kind: 'piece', about_label: 'A synthetic carousel', about_origin: 'transcript',
      shown: 'A synthetic reply about a cover', disliked: 'too busy', grade: 'anchored' })
    expect(await judgement('title')).toMatchObject({ about_kind: 'piece', about_ref: null, about_label: 'the synthetic carousel cover',
      about_origin: 'model_guess', disliked: 'still wrong', grade: 'partial' })
    expect(await judgement('work')).toMatchObject({ about_kind: 'asset', about_label: 'the closing card', about_origin: 'model_guess', grade: 'partial' })
    expect(await judgement('unnamed')).toMatchObject({ about_kind: null, about_label: null, about_origin: 'none', disliked: 'feels flat', grade: 'unanchored' })
    expect(await judgement('invented')).toMatchObject({ about_label: null, about_origin: 'none', grade: 'unanchored' })
  })

  it('shows the reader the title and the work, and stores neither', async () => {
    expect(seen.find(t => t.includes('still wrong'))).toContain('The work session he said it in was titled: Synthetic carousel cover, second pass')
    expect(seen.find(t => t.includes('drags every time'))).toContain('Work that session made around then: Redraw the synthetic closing card; Tidy a synthetic file')
    expect(seen.find(t => t.includes('too busy'))).not.toMatch(/The work session|Work that session/)
    const kept = (await client.query(`select count(*)::int as n from taste_judgements j
      where row_to_json(j)::text ~ 'second pass|Redraw the synthetic|Tidy a synthetic'`)).rows[0].n
    expect(kept).toBe(0)
    // The reports say what they said when they were filed.
    expect((await client.query(`select body from taste_reports order by said_at`)).rows.map(x => x.body)).toEqual(RECOVERED.map(x => x.body))
  })
})
