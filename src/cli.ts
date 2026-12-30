import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadConfig, DRIVE } from './config.ts'
import { connect, readOnly, type Db } from './db.ts'
import { writeEvidence, normalise, versionOf, withdrawUncollected, countVentureMismatch, type Evidence } from './evidence.ts'
import { collectGitTaste, githubFetcher } from './collect/gitTaste.ts'
import {
  collectIdeaTriage, collectVisibility, collectCreatorMoves, collectDriveArtifacts, collectFeedbackHistory,
} from './collect/supabaseSources.ts'
import { collectSpokenRules, sourceAccepted, SPOKEN_SOURCE } from './collect/spokenRules.ts'
import { collectDrive, sheetEvidence } from './collect/drive.ts'
import { collectVoiceFolder, VOICE_REF } from './collect/voiceFolder.ts'
import { collectInstagram } from './collect/instagram.ts'
import { syncCues } from './collect/feedbackCues.ts'
import { fileIncidents, sortFiledReports, syncReports } from './collect/sessionReports.ts'
import { AMEND_SOURCE, collectEngineAmends } from './collect/engineAmends.ts'
import { connectGoogle, googleConfigured, type Google } from './google.ts'
import { anthropicLlm, staged, type Llm } from './llm.ts'
import { Meter } from './meter.ts'
import { syncItems, tagItems, answeredItemEvidence, type TagResult } from './tag/items.ts'
import { readStyleVocab } from './tag/style.ts'
import { linkRequests } from './tag/links.ts'
import { machineStillShas, understandCards } from './tag/understand.ts'
import type { DriveFile } from './google.ts'
import { explainPending } from './explain/whys.ts'
import { judgePending } from './judge/judge.ts'
import { EXAM_BAR, EXAM_PROMPT_REV, buildExamSet, examCounts, scoreExam } from './exam/exam.ts'
import { extractSignals, patternsOf } from './signal/extract.ts'
import { distil, DISTIL_PROMPT_REV } from './distil/claims.ts'
import { capSkips, readChainCap } from './chainCap.ts'
import { propose, readThroughput, syncDecisions } from './publish/propose.ts'
import { score } from './score/scoreboard.ts'
import { readNorthStar } from './score/northStar.ts'
import { readTagger } from './score/tagger.ts'
import { githubApi } from './publish/harness.ts'
import { repeatedCorrections, repeatCounts, repeatEnvelopes, sendRepeats } from './publish/repeats.ts'
import { recordRepeatChecks } from './publish/repeatStandards.ts'
import { recordCutOff, recordRun, judgeRun, type RunRecord, type RunStatus } from './runs.ts'
import { runRejections } from './rejection/job.ts'
import { due, proposeRetro, readPieces, retro as retroReport, sinceLast } from './retro/retro.ts'
import { log } from './log.ts'

type Counts = Record<string, number | boolean | string>

interface Ctx {
  db: Db
  dry: boolean
  runId: string
  google: Google | null
  llm: Llm | null
  counts: Counts
  // False until the taste_ledger migration is applied; a dry run then reports
  // what it would write instead of failing on a missing table.
  ledger: boolean
  problems: string[]
  preview: Record<string, unknown>
  // Every machine still's sha256 (src/tag/understand.ts): bytes that are never his, so never a card or his action.
  machine: Set<string>
}

// What a real run would write, and how many rows already stored under the same identity carry another venture than
// src/venture.ts gives them now: "0 new rows" proves only that nothing is new, while 0 mismatched proves the code and
// the migration's backfill agree.
async function countNew(db: Db, rows: Evidence[], ledger: boolean): Promise<{ written: number; ventureMismatch: number }> {
  if (!rows.length) return { written: 0, ventureMismatch: 0 }
  if (!ledger) return { written: rows.length, ventureMismatch: 0 }
  const keys = rows.map(normalise).map(e => ({ s: e.source, r: e.sourceRef, v: versionOf(e) }))
  const [res] = await db.query<{ n: number }>(
    `select count(*)::int as n from jsonb_to_recordset($1::jsonb) as k(s text, r text, v text)
     where not exists (select 1 from public.taste_evidence e
                       where e.source = k.s and e.source_ref = k.r and e.source_version = k.v)`,
    [JSON.stringify(keys)],
  )
  return { written: Number(res?.n ?? 0), ventureMismatch: await countVentureMismatch(db, rows) }
}

async function collect(ctx: Ctx, cfg: ReturnType<typeof loadConfig>): Promise<void> {
  const groups: Array<[string, () => Promise<Evidence[]>]> = [
    ['git_taste', () => collectGitTaste(githubFetcher(cfg))],
    ['idea_triage', () => collectIdeaTriage(ctx.db)],
    ['visibility', () => collectVisibility(ctx.db)],
    ['creator_moves', () => collectCreatorMoves(ctx.db)],
    ['drive_artifacts', () => collectDriveArtifacts(ctx.db)],
    ['feedback_hist', () => collectFeedbackHistory(ctx.db)],
    // His read-aloud rules (src/collect/spokenRules.ts). The ledger refuses the source until content-engine's migration
    // lists it, so until then a real run reads nothing and counts it; a dry run still reads, to show what would come.
    ['spoken_rules', async () => {
      const ok = await sourceAccepted(ctx.db, SPOKEN_SOURCE)
      if (!ok) ctx.counts.spoken_rules_source_missing = 1
      return ok || ctx.dry ? collectSpokenRules(ctx.db) : []
    }],
    // His amended engine words (src/collect/engineAmends.ts): wording and design changes are his action; targeting
    // and problems go to the auditor's engine_incidents. Counts only in the log. content-engine's check lists the
    // source since 2026-12-02; if it ever does not, a real run files the incidents and writes no evidence.
    ['engine_amends', async () => {
      const { filed, result } = await collectEngineAmends(ctx.db)
      if (result.missing) { ctx.counts.engine_amends_table_missing = 1; return [] }
      ctx.counts.engine_amends_read = result.read
      ctx.counts.engine_amends_wording = result.wording
      ctx.counts.engine_amends_design = result.design
      ctx.counts.engine_amends_amount_only = result.amountOnly
      ctx.counts.engine_amends_other_fields = result.otherFields
      ctx.counts.engine_amends_unassigned = result.unassigned
      ctx.counts.engine_amends_incidents = result.incidents
      const incidents = filed.flatMap(f => f.incident ? [f.incident] : [])
      if (!ctx.dry) ctx.counts.engine_amends_incidents_filed = await fileIncidents(ctx.db, incidents)
      const ok = await sourceAccepted(ctx.db, AMEND_SOURCE)
      if (!ok) ctx.counts.engine_amend_source_missing = 1
      return ok || ctx.dry ? filed.flatMap(f => f.evidence ? [f.evidence] : []) : []
    }],
  ]
  if (ctx.ledger) groups.push(['inspiration_page', () => answeredItemEvidence(ctx.db)])
  if (ctx.google) {
    const g = ctx.google
    groups.push(['drive', () => collectDrive(g, ctx.machine)])
    groups.push(['what_i_like_sheet', async () => sheetEvidence(await g.readSheet(DRIVE.whatILikeSheet, 'A1:J500'), new Date().toISOString())])
    groups.push(['instagram', () => collectInstagram(g, new Date().toISOString())])
    // His voice folder: each screenshot transcribed once, so a run reads only what is new.
    groups.push(['voice_folder', async () => {
      const known = ctx.ledger
        ? new Set((await ctx.db.query<{ source_ref: string }>(`select source_ref from public.taste_evidence where source = 'drive_cold' and source_ref like $1`, [`${VOICE_REF}%`])).map(r => r.source_ref))
        : new Set<string>()
      return collectVoiceFolder(g, { known, llm: ctx.llm ? staged(ctx.llm, 'voice_folder') : null })
    }])
  }
  let seen = 0
  let written = 0
  let fullText = 0
  let mismatch = 0
  for (const [name, fn] of groups) {
    let rows: Evidence[]
    try {
      rows = await fn()
      const res = ctx.dry ? { seen: rows.length, ...await countNew(ctx.db, rows, ctx.ledger) } : await writeEvidence(ctx.db, rows, ctx.runId)
      ctx.counts[`seen_${name}`] = res.seen
      ctx.counts[`new_${name}`] = res.written
      seen += res.seen
      written += res.written
      fullText += 'fullText' in res ? res.fullText ?? 0 : 0
      mismatch += res.ventureMismatch ?? 0
      if (ctx.dry) ctx.preview[name] = rows.slice(0, 5)
      log({ stage: 'collect', source: name, seen: res.seen, written: res.written, dry_run: ctx.dry })
    } catch (err) {
      ctx.problems.push(`collect ${name}: ${(err as Error).message.slice(0, 120)}`)
      log({ stage: 'collect', source: name, status: 'failed', error_class: (err as Error).name })
      continue
    }
    // The page is read whole on every run, so an answer it no longer holds (Undo, or an edit) stops counting as his.
    // Only after its rows were collected and written: a failed read withdraws nothing.
    if (name === 'inspiration_page') {
      try {
        const w = await withdrawUncollected(ctx.db, 'inspiration_page', rows, !ctx.dry)
        ctx.counts.evidence_withdrawn = w.withdrawn
        ctx.counts.evidence_restored = w.restored
        ctx.counts.claims_recounted = w.recounted
        log({ stage: 'withdraw', source: name, evidence_withdrawn: w.withdrawn, evidence_restored: w.restored, claims: w.recounted, dry_run: ctx.dry })
      } catch (err) {
        ctx.problems.push(`withdraw ${name}: ${(err as Error).name}`)
        log({ stage: 'withdraw', source: name, status: 'failed', error_class: (err as Error).name })
      }
    }
    // The Instagram workbook is read whole too. A re-uploaded workbook (a new file id in every post's meta) gives each
    // post a new version, and the old one must stop standing beside it, or the feed's posts are read twice. A read
    // that found no rows withdraws nothing: an empty workbook is a broken read, never "every post is gone".
    if (name === 'instagram' && rows.length) {
      try {
        const w = await withdrawUncollected(ctx.db, 'drive_cold', rows, !ctx.dry)
        ctx.counts.feed_withdrawn = w.withdrawn
        ctx.counts.feed_restored = w.restored
        log({ stage: 'withdraw', source: name, feed_withdrawn: w.withdrawn, feed_restored: w.restored, dry_run: ctx.dry })
      } catch (err) {
        ctx.problems.push(`withdraw ${name}: ${(err as Error).name}`)
        log({ stage: 'withdraw', source: name, status: 'failed', error_class: (err as Error).name })
      }
    }
  }
  ctx.counts.seen = seen
  ctx.counts.written = written
  ctx.counts.evidence_full_text = fullText
  // A row keeps its venture, so a mismatch is never mended by a rewrite: the code or the backfill is wrong, and the run
  // says so.
  ctx.counts.venture_mismatch = mismatch
  if (mismatch) ctx.problems.push(`collect venture: ${mismatch} stored row(s) carry another venture than src/venture.ts gives them`)
}

/** Link the links he pasted to the cards their media became (src/tag/links.ts). A failure is recorded, never thrown. */
async function link(ctx: Ctx, files: Map<string, DriveFile>): Promise<number> {
  const l = await linkRequests(ctx.db, files, !ctx.dry).catch(err => {
    ctx.problems.push(`link: ${(err as Error).name}`)
    log({ stage: 'link', status: 'failed', error_class: (err as Error).name })
    return null
  })
  if (!l) return 0
  ctx.counts.requests_linked = l.linked
  ctx.counts.slides_folded = l.slides
  ctx.counts.notes_kept = l.notes
  log({ stage: 'link', requests_linked: l.linked, slides_folded: l.slides, notes_kept: l.notes, dry_run: ctx.dry })
  return l.linked
}

/** Tag the cards that need it. A throw from tagging as a whole (the database, Drive) is recorded, never thrown. */
async function tag(ctx: Ctx, cfg: ReturnType<typeof loadConfig>, files: Map<string, DriveFile>, limit: number, linked: boolean): Promise<TagResult | null> {
  if (!ctx.google || !ctx.llm) return null
  // content-engine's style vocabulary, read through the GitHub API (never edited here); a list that cannot be read is
  // its pinned copy, and the run says which (src/tag/style.ts).
  const v = await readStyleVocab(githubFetcher(cfg))
  ctx.counts.style_vocab_live = v.live ? 1 : 0
  if (v.pinned.length) ctx.counts.style_vocab_pinned = v.pinned.join(',')
  // The class only: an error's message can quote a row.
  const t = await tagItems(ctx.db, ctx.google, staged(ctx.llm, 'tag'), files, limit, !ctx.dry, linked ? { linked, budgetMs: CARDS_BUDGET_MS, vocab: v.vocab } : { vocab: v.vocab }).catch(err => {
    ctx.problems.push(`tagging stopped: ${(err as Error).name}`)
    log({ stage: 'tag', status: 'failed', error_class: (err as Error).name })
    return null
  })
  if (!t) return null
  ctx.counts.items_tagged = t.tagged
  ctx.counts.items_watched = t.watched
  ctx.counts.items_heard = t.heard
  ctx.counts.items_repaired = t.repaired
  ctx.counts.items_rehead = t.rehead
  ctx.counts.items_too_big = t.tooBig
  ctx.counts.items_gave_up = t.gaveUp
  ctx.counts.items_deferred = t.deferred
  ctx.counts.items_kinded = t.kinded
  ctx.counts.items_feeds = t.feeds
  ctx.counts.items_parts = t.parts
  ctx.counts.items_from_reading = t.fromReading
  ctx.counts.items_full_refused = t.fullRefused
  ctx.counts.items_tag_failed = t.failed
  ctx.counts.items_grounded = t.grounded
  ctx.counts.items_style_dropped = t.styleDropped
  ctx.counts.items_teaches_written = t.teachesWritten
  ctx.counts.items_quiet = t.quiet
  if (linked) ctx.counts.waiting_for_reading = t.waitingForReading
  if (t.failed) ctx.problems.push(`tagging failed on ${t.failed} item(s): ${Object.keys(t.failures).join(', ')}`)
  const unheard = Object.values(t.unheard).reduce((a, b) => a + b, 0)
  ctx.counts.items_unheard = unheard
  if (unheard) ctx.problems.push(`no words heard from ${unheard} video(s): ${Object.keys(t.unheard).join(', ')}`)
  return t
}

/** The understanding pass (src/tag/understand.ts): measured production tags and machine stills on each card. No model. */
async function understand(ctx: Ctx, files: Map<string, DriveFile>): Promise<void> {
  const u = await understandCards(ctx.db, files, !ctx.dry).catch(err => {
    ctx.problems.push(`understand: ${(err as Error).name}`)
    log({ stage: 'understand', status: 'failed', error_class: (err as Error).name })
    return null
  })
  if (!u) return
  Object.assign(ctx.counts, { items_understood_read: u.read, items_understood: u.understood, items_machine_stills: u.stills })
  log({ stage: 'understand', dry_run: ctx.dry, items: u.read, written: u.understood })
}

/**
 * His feedback on ideas and cards, and his presses on the publish board, as cues the Sunday session draws on
 * (src/collect/feedbackCues.ts). The cards are read only when the ledger's tables are there. Until content-engine's
 * feedback_cues migration is applied the stage writes nothing and says so in its counts (cues_table_missing), without
 * failing the run. A failure is recorded, never thrown. A stage that finishes puts cues_board in the run's counts, which
 * is how the next run knows when the board was last read.
 */
async function cues(ctx: Ctx): Promise<void> {
  const r = await syncCues(ctx.db, staged(ctx.llm, 'cues'), { write: !ctx.dry, cards: ctx.ledger }).catch(err => {
    ctx.problems.push(`cues: ${(err as Error).name}`)
    log({ stage: 'cues', status: 'failed', error_class: (err as Error).name })
    return null
  })
  if (!r) return
  const counts = {
    cues_inputs: r.inputs, cues_open: r.cues, cues_inserted: r.inserted, cues_updated: r.updated, cues_withdrawn: r.withdrawn,
    cues_superseded: r.superseded, cues_guessed: r.guessed, cues_reused: r.reused, cues_skipped: r.skipped,
    cues_unclassified: r.unclassified, cues_failed: r.failed, cues_table_missing: r.missing ? 1 : 0,
    cues_board: r.board, cues_board_wordless: r.boardWordless, cues_offday: r.offday, cues_board_unfiled: r.boardUnfiled,
    cues_board_unfiled_new: r.boardUnfiledNew, cues_board_unread: r.boardUnread, cues_board_missing: r.boardMissing ? 1 : 0,
  }
  Object.assign(ctx.counts, counts)
  if (r.failed) ctx.problems.push(`cues: the model gave no guess for ${r.failed} answer(s)`)
  // His words on a press are never cut to fit or filed under a guess, so a press that cannot be filed is said: while its
  // board is live, and once when it is saved on an older one. After that it is counted (cues_board_unfiled), so one
  // document nobody edits never keeps every later run red and hides what else fails.
  if (r.boardUnfiledNew) ctx.problems.push(`cues: ${r.boardUnfiledNew} press(es) of his on the board not filed (no idea id, or words longer than a cue holds)`)
  log({ stage: 'cues', dry_run: ctx.dry, ...counts })
}

/**
 * What sessions in other repositories reported through Control Center's report_to_taste_engine tool, filed as his
 * words or as an observation, and anything that is not taste left for the internal auditor (src/collect/sessionReports.ts). Needs the ledger, and content-engine's taste_reports
 * migration: until it is applied the stage reads nothing and counts reports_table_missing. A failure is recorded,
 * never thrown.
 */
async function reports(ctx: Ctx): Promise<void> {
  if (!ctx.ledger) return
  const r = await syncReports(ctx.db, ctx.runId, { write: !ctx.dry }).catch(err => {
    ctx.problems.push(`reports: ${(err as Error).name}`)
    log({ stage: 'reports', status: 'failed', error_class: (err as Error).name })
    return null
  })
  if (!r) return
  const counts = {
    reports_read: r.read, reports_words: r.words, reports_observations: r.observations, reports_cues: r.cues,
    reports_refused: r.refused, reports_unassigned: r.unassigned, reports_venture_mismatch: r.ventureMismatch,
    reports_evidence_written: r.evidenceWritten, reports_table_missing: r.missing ? 1 : 0,
    reports_not_taste: r.notTaste, reports_mixed: r.mixed, reports_incidents_filed: r.incidentsFiled,
  }
  // Reports filed before the sort (or under an older rev) are sorted the same way, so nothing that is not taste stays in
  // the ledger because it arrived early.
  const s = await sortFiledReports(ctx.db, { write: !ctx.dry }).catch(err => {
    ctx.problems.push(`reports sort: ${(err as Error).name}`)
    return null
  })
  if (s) Object.assign(counts, { reports_resorted: s.read, reports_withdrawn_not_taste: s.withdrawn, reports_resort_incidents_filed: s.incidentsFiled })
  Object.assign(ctx.counts, counts)
  // A report held with no venture is never filed under a guess, and never quietly left: the run fails until the session's
  // repository is mapped (taste_venture_repositories) or the report names its venture.
  if (r.unassigned) ctx.problems.push(`reports venture: ${r.unassigned} report(s) held with no venture`)
  if (r.ventureMismatch) ctx.problems.push(`reports venture: ${r.ventureMismatch} filed report(s) whose evidence carries another venture`)
  log({ stage: 'reports', dry_run: ctx.dry, ...counts })
}

/**
 * What each thing he typed was about, what he liked or disliked, and why (src/judge/judge.ts). Fixed rules first, then
 * one model call a row, at most 150 a run. Until content-engine's taste_judgements migration is applied a real run
 * writes nothing and counts judgements_table_missing. A failure is recorded, never thrown. With no model the fixed
 * rules still run and the rest wait (judge_waiting). It starts by clearing the judgements of evidence he has withdrawn
 * (judge_withdrawn; judge_strikes_kept of them are kept, emptied, because he struck them).
 */
async function judge(ctx: Ctx): Promise<void> {
  const r = await judgePending(ctx.db, staged(ctx.llm, 'judge'), ctx.runId, { write: !ctx.dry }).catch(err => {
    ctx.problems.push(`judge: ${(err as Error).name}`)
    log({ stage: 'judge', status: 'failed', error_class: (err as Error).name })
    return null
  })
  if (!r) return
  const counts = {
    judgements_table_missing: r.missing ? 1 : 0, judge_withdrawn: r.withdrawn, judge_strikes_kept: r.strikesKept,
    judge_pending: r.pending, judge_by_rule: r.byRule, judge_asked: r.asked,
    judge_failed: r.failed, judge_waiting: r.waiting, judge_written: r.judged, judge_anchored: r.anchored,
    judge_partial: r.partial, judge_unanchored: r.unanchored, judge_set_aside: r.setAside, judge_in_force: r.inForce, judge_not_alone: r.notAlone,
    judge_phrases_dropped: r.phrasesDropped, judge_refused: r.refused, judge_repaired: r.repaired, in_force_conflicts: r.conflicts,
  }
  Object.assign(ctx.counts, counts)
  if (r.failed) ctx.problems.push(`judge failed on ${r.failed} item(s): ${Object.entries(r.failures).map(([why, n]) => `${why} ${n}`).sort().join(', ')}`)
  if (r.refused) ctx.problems.push(`judge: ${r.refused} judgement(s) refused by the database`)
  if (ctx.dry) ctx.preview.judge = r.preview
  log({ stage: 'judge', dry_run: ctx.dry, ...counts })
}

async function daily(ctx: Ctx, cfg: ReturnType<typeof loadConfig>, now: Date): Promise<{ status: RunStatus; reason: string | null }> {
  // The page's own answers live in a ledger table too.
  if (!ctx.ledger) ctx.counts.ledger_missing = true
  await collect(ctx, cfg)
  // After collect, before cues: a report's evidence and cue are written in the same run. The cues stage never reads
  // or retires a session_report cue (it reads only its own sources).
  await reports(ctx)
  await cues(ctx)
  if (!ctx.ledger) return finish(ctx, Number(ctx.counts.seen ?? 0))
  // After reports, before explain and signals: what is judged today stops or starts counting today.
  await judge(ctx)
  if (ctx.google) {
    const items = await syncItems(ctx.db, ctx.google, !ctx.dry, ctx.machine).catch(err => { ctx.problems.push(`items: ${(err as Error).message.slice(0, 120)}`); return null })
    if (items) {
      ctx.counts.items_seen = items.seen
      ctx.counts.items_new = items.written
      ctx.counts.items_machine_skipped = items.machine
      ctx.counts.items_duplicates = items.duplicates
      ctx.counts.items_machine_files_skipped = items.machineFiles
      ctx.counts.items_collection_set = items.collected
      // The same linking the cards job does, so no pasted link depends on Control Center's knock.
      await link(ctx, items.files)
      // His evidence is read either way, so the run still explains when tagging stops.
      // Over content-engine's $15 a week chain, its daily sweep skips this tagging (src/chainCap.ts): the cards wait for
      // the next week, or for the cards job he starts. A cap that cannot be read skips nothing.
      const cap = await readChainCap(ctx.db, now)
      ctx.counts.chain_cap_unread = cap.read ? 0 : 1
      if (capSkips(cap, 'tag')) {
        ctx.counts.items_tag_skipped_chain_cap = 1
        log({ stage: 'tag', status: 'skipped', items_tag_skipped_chain_cap: 1 })
      } else await tag(ctx, cfg, items.files, 60, false)
      await understand(ctx, items.files)
    }
  }
  if (ctx.llm) {
    const ex = await explainPending(ctx.db, staged(ctx.llm, 'explain'), ctx.runId, { write: !ctx.dry })
    ctx.counts.explain_items = ex.items
    ctx.counts.whys = ex.whys
    ctx.counts.explain_repaired = ex.repaired
    if (ex.failed) ctx.problems.push(`explain failed on ${ex.failed} item(s)`)
    const judged = judgeRun(ex.items, ex.whys)
    if (judged.status === 'failed') ctx.problems.push(judged.reason!)
    await signals(ctx, staged(ctx.llm, 'signals'))
  }
  const s = await syncDecisions(ctx.db, !ctx.dry)
  ctx.counts.retired = s.retired
  // After his decisions are synced, so a rule he turned down today is out of today's reading. A reading that fails is
  // a problem and leaves no number: never a 0.
  try { Object.assign(ctx.counts, await readNorthStar(ctx.db, now)) } catch (err) { ctx.problems.push(`north star: ${(err as Error).name}`) }
  // How the tagger's guesses compare with his answers, and whether it still names more than one route (src/score/tagger.ts).
  try { Object.assign(ctx.counts, await readTagger(ctx.db)) } catch (err) { ctx.problems.push(`tagger: ${(err as Error).name}`) }
  return finish(ctx, Number(ctx.counts.seen ?? 0))
}

async function weekly(ctx: Ctx, now: Date): Promise<{ status: RunStatus; reason: string | null }> {
  if (!ctx.ledger) { ctx.problems.push('taste ledger tables are missing: apply the taste_ledger migration'); return finish(ctx, 0) }
  const s = await syncDecisions(ctx.db, !ctx.dry)
  ctx.counts.retired = s.retired
  if (ctx.llm) {
    const d = await distil(ctx.db, staged(ctx.llm, 'distil'), ctx.runId, !ctx.dry)
    Object.assign(ctx.counts, { distil_whys: d.whys, drafted: d.drafted, resolved: d.resolved, claims: d.written, distil_repaired: d.repaired,
      distil_ventures: d.ventures, distil_ventures_skipped: d.skipped, distil_calls: d.calls, distil_splits: d.splits,
      distil_rev: DISTIL_PROMPT_REV })
    if (d.failed) ctx.problems.push(`distil: the model answer was refused, cut off or unparsed (${d.failures.join(', ')})`)
    if (d.failures.length) ctx.counts.distil_failures = d.failures.join(', ')
  }
  const p = await propose(ctx.db, now, !ctx.dry)
  Object.assign(ctx.counts, { eligible: p.eligible, proposed: p.proposed, held_paused: p.held_paused,
    sitting_questions: p.sitting, sitting_carried: p.carried, sitting_conflicts: p.conflicts, sitting_conflicts_asked: p.conflicts_asked,
    sitting_shared: p.shared, sitting_shared_asked: p.shared_asked })
  // Whether he is deciding what reaches him: a ceiling with proposals open for weeks is stalled (counts only).
  Object.assign(ctx.counts, await readThroughput(ctx.db, now))
  const sc = await score(ctx.db, now, !ctx.dry)
  Object.assign(ctx.counts, { score_weeks: sc.weeks, metrics: sc.metrics })
  if (ctx.dry) ctx.preview.scoreboard = sc.rows
  return finish(ctx, 1)
}

/**
 * Each answer of his as countable taste signals (src/signal/extract.ts). Until content-engine's taste_signals migration
 * is applied, a real run writes nothing and asks no model, and says so in its counts (signals_table_missing); a dry run
 * still reads, so its preview shows what the stage would keep. A failure is recorded, never thrown.
 */
async function signals(ctx: Ctx, llm: Llm): Promise<void> {
  const r = await extractSignals(ctx.db, llm, ctx.runId, { write: !ctx.dry }).catch(err => {
    ctx.problems.push(`signals: ${(err as Error).name}`)
    log({ stage: 'signals', status: 'failed', error_class: (err as Error).name })
    return null
  })
  if (!r) return
  const counts = {
    signals_items: r.items, signals_reread: r.reread, signals_written: r.signals, signals_krish: r.krish,
    signals_action: r.action, signals_guess: r.guess, signals_other: r.other, signals_dropped: r.dropped,
    signals_failed: r.failed, signals_repaired: r.repaired, signals_table_missing: r.missing ? 1 : 0,
    signals_held: r.held, signals_restored: r.restored,
  }
  Object.assign(ctx.counts, counts)
  if (r.failed) ctx.problems.push(`signals failed on ${r.failed} item(s)`)
  // Answers read and not one signal kept is a broken stage, never a quiet one.
  const judged = judgeRun(r.items - r.failed, r.signals)
  if (judged.status === 'failed') ctx.problems.push(`signals: ${judged.reason}`)
  if (ctx.dry) ctx.preview.signals = { patterns: patternsOf(r.preview.signals), other_labels: r.preview.otherLabels, signals: r.preview.signals }
  log({ stage: 'signals', dry_run: ctx.dry, ...counts })
}

/** The most cards one cards run tags, and when it stops starting them: the job is cancelled at 15 minutes. */
const CARDS_LIMIT = 10
const CARDS_BUDGET_MS = 8 * 60_000

// The quick job for links he pasted on the Inspiration board: make the cards their media became, link each request to
// its card, and tag the linked cards from content-watcher's reading. No collecting, explaining or watching: a linked
// card with no reading yet is left for the daily job.
async function cards(ctx: Ctx, cfg: ReturnType<typeof loadConfig>): Promise<{ status: RunStatus; reason: string | null }> {
  if (!ctx.ledger) { ctx.problems.push('taste ledger tables are missing: apply the taste_ledger migration'); return finish(ctx, 0) }
  if (!ctx.google) return finish(ctx, 0)
  const items = await syncItems(ctx.db, ctx.google, !ctx.dry, ctx.machine).catch(err => { ctx.problems.push(`items: ${(err as Error).message.slice(0, 120)}`); return null })
  if (!items) return finish(ctx, 0)
  ctx.counts.items_seen = items.seen
  ctx.counts.items_new = items.written
  ctx.counts.items_machine_files_skipped = items.machineFiles
  ctx.counts.items_collection_set = items.collected
  const linked = await link(ctx, items.files)
  const t = await tag(ctx, cfg, items.files, CARDS_LIMIT, true)
  await understand(ctx, items.files)
  return finish(ctx, linked + (t ? t.tagged + t.failed + t.rehead + t.waitingForReading : 0))
}

// Send the week's repeated corrections to ai-harness's ledger, where its North Star reads them. It no longer proposes
// the approved taste rules to ai-harness by pull request (Ruling, Krish, 2026-12-07; src/publish/harness.ts).
async function harness(ctx: Ctx, cfg: ReturnType<typeof loadConfig>): Promise<{ status: RunStatus; reason: string | null }> {
  if (!ctx.ledger) { ctx.problems.push('taste ledger tables are missing: apply the taste_ledger migration'); return finish(ctx, 0) }
  // The harness's North Star reading (src/publish/repeats.ts): read from the database alone, so it is counted even
  // when the pull request half cannot run.
  const reading = await repeatedCorrections(ctx.db, new Date())
  // Each repeat linked to the floor standards its evidence produced, written to content-engine's taste_repeat_checks
  // for its repeat gate (never on a dry run), and the gate's runs of the week classed (src/publish/repeatStandards.ts).
  const checked = await recordRepeatChecks(ctx.db, reading, { write: !ctx.dry })
  Object.assign(ctx.counts, repeatCounts(reading, checked.gate), checked.counts)
  ctx.problems.push(...checked.problems)
  if (!cfg.HARNESS_SYNC_TOKEN) { ctx.problems.push('harness: HARNESS_SYNC_TOKEN not configured'); return finish(ctx, 0) }
  const gh = githubApi(cfg.HARNESS_REPO, cfg.HARNESS_SYNC_TOKEN)
  // Each repeat goes to the harness's own ledger, where its North Star and weekly proposer read it. Resending a week
  // is harmless: the event ids are fixed, and ai-harness records each once.
  // The week's reading marker goes last, also when there is no repeat, so a 0 there is a reading, not a silence.
  const envelopes = repeatEnvelopes(reading, checked.gate)
  ctx.counts.repeat_envelopes_sent = 0
  ctx.counts.reading_marker_sent = false
  if (!ctx.dry) {
    try {
      await sendRepeats(gh, envelopes)
      ctx.counts.repeat_envelopes_sent = reading.repeats.length
      ctx.counts.reading_marker_sent = true
    } catch (e) { ctx.problems.push(`harness: repeats not sent to the harness ledger: ${(e as Error).message}`) }
  }
  return finish(ctx, 1)
}

// The Rejections job (src/rejection/job.ts): the floor beside the ceiling. His Rejections folder, the dislikes sessions
// report and the capture inbox, filed with a frame, strip or clip kept and never a master; the standards drafted and,
// with --propose, put to him; the floor rendered and proposed to content-engine by pull request.
async function rejections(ctx: Ctx, cfg: ReturnType<typeof loadConfig>, now: Date, propose: boolean): Promise<{ status: RunStatus; reason: string | null }> {
  const r = await runRejections({ db: ctx.db, google: ctx.google, llm: staged(ctx.llm, 'rejections'), cfg, runId: ctx.runId, write: !ctx.dry, propose, now })
  Object.assign(ctx.counts, r.counts)
  ctx.problems.push(...r.problems)
  if (ctx.dry) Object.assign(ctx.preview, r.preview)
  log({ stage: 'rejections', dry_run: ctx.dry, ...r.counts })
  return finish(ctx, r.input)
}

// The retrospective (src/retro/retro.ts): his scores and engagement joined to how each piece was made, one feature that
// scored well and one that scored badly put to him as proposals. No model is called. It runs when it is due (a month,
// or four newly scored pieces), so Control Center's clock may dispatch it daily; --force runs it regardless.
async function retroJob(ctx: Ctx, now: Date, force: boolean): Promise<{ status: RunStatus; reason: string | null }> {
  const read = await readPieces(ctx.db)
  if (read.scoresMissing) {
    ctx.counts.retro_scores_missing = 1
    if (!ctx.dry) ctx.problems.push('retro: piece_scores is missing: apply the piece_scores migration')
    return finish(ctx, 0)
  }
  const since = await sinceLast(ctx.db)
  const when = due(now, since.last, since.newlyScored)
  Object.assign(ctx.counts, { retro_pieces: read.pieces.length, retro_newly_scored: since.newlyScored, retro_due: when.due,
    retro_engagement_read: read.engagementRead ? 1 : 0 })
  if (!when.due && !force) return { status: 'skipped', reason: when.why }
  const report = retroReport(read.pieces)
  Object.assign(ctx.counts, { retro_scored: report.scored, retro_engaged: report.engaged, retro_features: report.stats.length,
    retro_claims: report.claims.length, retro_held: report.held.length })
  ctx.counts.retro_proposed = await proposeRetro(ctx.db, report, now, !ctx.dry)
  if (ctx.dry) ctx.preview.retro = report
  log({ stage: 'retro', dry_run: ctx.dry, retro_scored: report.scored, retro_claims: report.claims.length })
  return finish(ctx, report.scored)
}

// The exam (src/exam/exam.ts): things he already decided, with his verdict hidden. Without --model it only builds and
// counts the set, which costs nothing. With it a reader is asked each item (one paid call each) and scored against the
// bar. The set and the answers go only to preview/, which is gitignored: never to this repository or its logs.
async function exam(ctx: Ctx): Promise<{ status: RunStatus; reason: string | null }> {
  const items = await buildExamSet(ctx.db)
  Object.assign(ctx.counts, examCounts(items), { exam_bar: EXAM_BAR })
  ctx.preview.exam = { set: items }
  if (ctx.llm && items.length) {
    const s = await scoreExam(ctx.db, staged(ctx.llm, 'exam'), items)
    Object.assign(ctx.counts, { exam_asked: s.asked, exam_right: s.right, exam_failed: s.failed, exam_rev: EXAM_PROMPT_REV })
    if (s.pct !== null) ctx.counts.exam_score_pct = s.pct
    if (s.passed !== null) ctx.counts.exam_passed = s.passed ? 1 : 0
    if (s.failed) ctx.problems.push(`exam: the reader gave no answer for ${s.failed} item(s)`)
    ctx.preview.exam = { set: items, answers: s.answers }
  }
  log({ stage: 'exam', dry_run: ctx.dry, ...ctx.counts })
  return finish(ctx, items.length)
}

function finish(ctx: Ctx, input: number): { status: RunStatus; reason: string | null } {
  if (ctx.problems.length) return { status: 'failed', reason: ctx.problems.join('; ').slice(0, 600) }
  if (input === 0) return { status: 'skipped', reason: 'no input' }
  return { status: 'ok', reason: null }
}

/** What names a run in its counts: Control Center's clock when it started it, and the GitHub run it was. */
function runNames(clock: boolean): Counts {
  // A run started again keeps its id, so its attempt is part of its name.
  const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_RUN_ID}/${process.env.GITHUB_RUN_ATTEMPT ?? '1'}` : null
  return { ...(clock ? { clock: 'control-center' } : {}), ...(run ? { github_run: run } : {}) }
}

async function cutOff(name: string, trigger: RunRecord['trigger'], clock: boolean): Promise<void> {
  const counts = runNames(clock)
  if (!/^(daily|weekly|harness|cards|rejections|retro)$/.test(name) || !counts.github_run) {
    console.error('usage: engine cut-off daily|weekly|harness|cards|rejections|retro, inside the GitHub run that was stopped')
    process.exit(2)
  }
  const db = await connect(loadConfig())
  const recorded = await recordCutOff(db, { job: `taste_${name}` as RunRecord['job'], trigger, counts })
  log({ stage: 'run', job: `taste_${name}`, status: recorded ? 'failed' : 'already recorded', cut_off: recorded })
  await db.close()
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const job = args[0]
  const dry = args.includes('--dry-run')
  // A dry run that costs nothing: collect and count, but call no model.
  const noModel = args.includes('--no-model')
  // A run Control Center's clock dispatches (api/_tasteClock.ts) is a scheduled run like --cron, so it records 'cron'
  // (content_engine_runs allows cron, manual and watch) and names its clock in the counts; a hand dispatch stays manual.
  const clock = args.includes('--clock')
  const trigger = args.includes('--cron') || clock ? 'cron' : 'manual'
  // Put the floor's standards to him (rejections only). Off unless asked: his yes comes before the first batch.
  const proposeFloor = args.includes('--propose')
  // The run of this job that GitHub stopped, recorded by the workflow's last step (src/runs.ts, recordCutOff).
  if (job === 'cut-off') return cutOff(args[1] ?? '', trigger, clock)
  if (job !== 'daily' && job !== 'weekly' && job !== 'harness' && job !== 'cards' && job !== 'rejections' && job !== 'retro' && job !== 'exam') {
    console.error('usage: engine daily|weekly|harness|cards|rejections|retro [--dry-run] [--no-model] [--cron] [--clock] [--preview] [--propose] [--force]\n       engine exam [--dry-run] [--model]\n       engine cut-off <job> [--cron] [--clock]')
    process.exit(2)
  }
  const cfg = loadConfig()
  const started = new Date()
  const raw = await connect(cfg)
  const db = dry ? readOnly(raw) : raw
  // Every model call of the run, posted to Control Center's usage meter as it goes and at the end (src/meter.ts).
  const meter = new Meter()
  const meterDay = started.toISOString().slice(0, 10)
  const stopPosting = dry ? () => {} : meter.postEvery(raw, meterDay)
  const ctx: Ctx = {
    db, dry, runId: randomUUID(), google: null, llm: null, counts: { dry_run: dry, ...runNames(clock) }, ledger: false, problems: [], preview: {}, machine: new Set(),
  }
  const [reg] = await db.query<{ ok: boolean }>(
    `select to_regclass('public.taste_evidence') is not null and to_regclass('public.inspiration_items') is not null as ok`,
  )
  ctx.ledger = Boolean(reg?.ok)
  // Machine stills are never his, wherever a copy turns up. A read that fails is a problem, and the run goes on: the
  // stills sit outside his tree by design, so this is the second guard, not the first.
  if (job === 'daily' || job === 'cards') {
    try { ctx.machine = await machineStillShas(db) } catch (err) { ctx.problems.push(`items: machine stills unread (${(err as Error).name})`) }
    ctx.counts.machine_stills_known = ctx.machine.size
  }
  // The rejections job has its own tables (src/rejection/store.ts) and needs the ledger only for session reports.
  if (!ctx.ledger && !dry && job !== 'rejections' && job !== 'retro') ctx.problems.push('taste ledger tables are missing: apply the taste_ledger migration')

  // A scheduled run without its credentials is a broken run, not a quiet one.
  // The harness job reads the database and GitHub only: no Google, no model.
  // The retrospective reads the database only: no Google, no model.
  // The exam reads the database only, and asks a model only when told to (--model): it is paid, one call an item.
  if (job === 'exam') {
    if (args.includes('--model')) {
      if (cfg.ANTHROPIC_API_KEY) ctx.llm = anthropicLlm(cfg, meter, job)
      else ctx.problems.push('ANTHROPIC_API_KEY not configured: the exam set was built and no reader was scored')
    }
  } else if (job !== 'harness' && job !== 'retro') {
    if (googleConfigured(cfg)) ctx.google = await connectGoogle(cfg)
    else if (!dry) ctx.problems.push('Google service account not configured: Drive and Inspiration cards skipped')
    if (cfg.ANTHROPIC_API_KEY && !noModel) ctx.llm = anthropicLlm(cfg, meter, job)
    else if (!dry) ctx.problems.push(noModel ? 'run with --no-model: tagging and explaining skipped' : 'ANTHROPIC_API_KEY not configured: tagging and explaining skipped')
  }

  let outcome: { status: RunStatus; reason: string | null }
  try {
    outcome = job === 'daily' ? await daily(ctx, cfg, started) : job === 'weekly' ? await weekly(ctx, started) : job === 'cards' ? await cards(ctx, cfg)
      : job === 'rejections' ? await rejections(ctx, cfg, started, proposeFloor) : job === 'retro' ? await retroJob(ctx, started, args.includes('--force'))
      : job === 'exam' ? await exam(ctx)
      : await harness(ctx, cfg)
  } catch (err) {
    outcome = { status: 'failed', reason: `${(err as Error).name}: ${(err as Error).message}`.slice(0, 600) }
  }

  // What the run's model calls cost, on the meter that holds the chain to $15 a week. A dry run's calls cost the same,
  // so they are counted here too, but only a real run writes. A meter that cannot be written fails the run: a cost
  // that never reaches the figure is the gap this closes.
  stopPosting()
  const m = meter.totals()
  Object.assign(ctx.counts, { meter_calls: m.calls, meter_failed: m.failed, meter_usd: Math.round(m.usd * 1e4) / 1e4,
    meter_usd_uncached: Math.round(m.usdUncached * 1e4) / 1e4, meter_cache_read_tokens: m.cacheRead, meter_cache_write_tokens: m.cacheWrite })
  if (!dry) {
    try {
      await meter.flush(raw, meterDay)
      ctx.counts.meter_rows = meter.rows(meterDay).length
    } catch (err) {
      ctx.counts.meter_rows = 0
      const reason = `meter: ${(err as Error).name}`
      outcome = { status: 'failed', reason: [outcome.reason, reason].filter(Boolean).join('; ').slice(0, 600) }
      ctx.problems.push(reason)
    }
  }

  log({ stage: 'run', job: `taste_${job}`, status: outcome.status, dry_run: dry, ...ctx.counts })
  // Which stages had a problem, by their fixed names only; the messages stay out of the public log.
  if (outcome.reason) console.log(JSON.stringify({ reason_class: outcome.status, problems: ctx.problems.length, problem_at: [...new Set(ctx.problems.map(p => /^(collect \w+|withdraw \w+|reports venture|items|link|understand|cues|tagging|no words heard|explain|judge|signals|distil|harness|rejections \w+|rejections|taste ledger|Google|ANTHROPIC_API_KEY|run with --no-model|meter|north star|tagger|retro|exam)/.exec(p)?.[1] ?? 'other'))] }))
  if ((dry && args.includes('--preview')) || job === 'exam') {
    // Readable, so local only: preview/ is gitignored and never uploaded.
    mkdirSync('preview', { recursive: true })
    writeFileSync(`preview/${job}-${started.toISOString().slice(0, 19).replace(/:/g, '-')}.json`,
      JSON.stringify({ outcome, counts: ctx.counts, problems: ctx.problems, preview: ctx.preview }, null, 2))
  }
  if (!dry) {
    await recordRun(raw, { job: `taste_${job}`, trigger, status: outcome.status, reason: outcome.reason, counts: ctx.counts, startedAt: started })
  }
  await raw.close()
  if (outcome.status === 'failed') process.exitCode = 1
}

// An error escaping main would print its whole object into a public Actions
// log. Print only what kind of failure it was, and fail the job.
await main().catch((err: unknown) => {
  const e = err as { code?: unknown; name?: unknown; errors?: Array<{ code?: unknown }> }
  const code = typeof e?.code === 'string' ? e.code : typeof e?.errors?.[0]?.code === 'string' ? e.errors[0].code : null
  const timedOut = /connection timeout|timed out/i.test(String((err as Error)?.message ?? ''))
  const hint = timedOut || code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ENETUNREACH'
    ? 'database unreachable: use the session pooler URL'
    : code === '28P01' ? 'database password rejected: check the password in DATABASE_URL (URL-encode symbols)'
    : null
  log({ stage: 'run', status: 'failed', error_class: typeof e?.name === 'string' ? e.name : 'Error', code, hint })
  process.exitCode = 1
})
