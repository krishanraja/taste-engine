import type { Db } from './db.ts'

// Runs are recorded in content-engine's existing ledger, which Control
// Center's done-check already reads. Jobs: taste_daily, taste_weekly, taste_harness, taste_cards (the quick job for
// links he pasted), taste_rejections (the floor, src/rejection/), taste_retro (the retrospective, src/retro/) and
// taste_exam (the exam, src/exam/, run by hand); content_engine_runs allows any job matching
// ^[a-z][a-z0-9_]{1,63}$.
export type RunStatus = 'ok' | 'skipped' | 'failed'

export interface RunRecord {
  job: 'taste_daily' | 'taste_weekly' | 'taste_harness' | 'taste_cards' | 'taste_rejections' | 'taste_retro' | 'taste_exam'
  trigger: 'cron' | 'manual'
  status: RunStatus
  reason: string | null
  counts: Record<string, number | boolean | string>
  startedAt: Date
}

export async function recordRun(db: Db, run: RunRecord): Promise<void> {
  await db.query(
    `insert into public.content_engine_runs (job, trigger, status, reason, counts, started_at, finished_at)
     values ($1, $2, $3, $4, $5::jsonb, $6, now())`,
    [run.job, run.trigger, run.status, run.reason?.slice(0, 600) ?? null, JSON.stringify(run.counts), run.startedAt.toISOString()],
    { write: true },
  )
}

/** The reason a run that was stopped before it could record itself carries. */
export const CUT_OFF = 'the run was cut off before it recorded itself (the job was cancelled or passed its time limit)'

/**
 * A run GitHub stopped (its time limit, or a cancel) never reaches recordRun, so three weekly runs in December 2026 left
 * no row and nothing said they were missed. Each job's workflow runs `engine cut-off <job>` when it was cancelled, which
 * records the run as failed. It writes nothing when the run did record itself (its row names the same GitHub run), and
 * the row says failed, not running, because the ledger allows ok, skipped and failed only. When it started is not
 * known here, so both times are when it was found.
 */
export async function recordCutOff(db: Db, run: { job: RunRecord['job']; trigger: RunRecord['trigger']; counts: RunRecord['counts'] }): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    `insert into public.content_engine_runs (job, trigger, status, reason, counts, started_at, finished_at)
     select $1, $2, 'failed', $3, $4::jsonb, now(), now()
     where not exists (select 1 from public.content_engine_runs r where r.job = $1 and r.counts->>'github_run' = $5)
     returning id::text`,
    [run.job, run.trigger, CUT_OFF, JSON.stringify({ ...run.counts, cut_off: 1 }), String(run.counts.github_run ?? '')],
    { write: true },
  )
  return rows.length > 0
}

// A green run that produced nothing from real input is a failure, not a
// quiet success. Zero input is a valid skip.
export function judgeRun(input: number, output: number, minInputForOutput = 5): { status: RunStatus; reason: string | null } {
  if (input === 0) return { status: 'skipped', reason: 'no new input' }
  if (input >= minInputForOutput && output === 0) {
    return { status: 'failed', reason: `${input} new inputs produced 0 outputs` }
  }
  return { status: 'ok', reason: null }
}
