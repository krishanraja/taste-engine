import { hasDefectWords } from '../rejection/defects.ts'

// What a session report is: taste, or a problem that belongs to the internal auditor (Krish, 2026-11-26: "Anything
// that isn't a matter of taste or creative preference should go to the internal auditor").
//
// Sessions are told to send only preferences to report_to_taste_engine and defects to record_harness_observation
// (Ruling, Krish, 2026-11-23), but reports still arrive that are about how a session, an engine or a pipeline behaved:
// a token that is missing, an approval queue, a board that does not save, how to report an error. Those are not taste.
// This sort keeps them out of the ledger and files them where the auditor reads failures (content-engine's
// engine_incidents, counted in Control Center's engine_failures feed).
//
// Fixed rules, never a model (AGENTS.md rule 3). When in doubt a report stays taste: a report that names both a
// process and how something should look, read or feel is `mixed`, kept whole as taste and also filed as an incident,
// so neither half is lost. Only a report with process words and no word of judgement leaves the ledger.

/** Bump when a rule below changes what is sorted where. */
export const REPORT_SORT_REV = 'reports-2026-11-26'

export type ReportClass = 'taste' | 'mixed' | 'not_taste'

// How a session, engine, pipeline or app behaved: the auditor's subject, never taste on its own.
const PROCESS_WORDS = new RegExp([
  '\\btokens?\\b', '\\bsecrets?\\b', '\\bcredentials?\\b', 'api key', '\\bcron\\b', 'github actions?', '\\bci\\b',
  '\\bdeploy(?:s|ed|ment)?\\b', '\\bmigrations?\\b', 'typecheck', '\\btests? pass', 'node_modules', 'merge(?:d)? (?:it )?to main',
  'pull requests?', '\\bprs?\\b', '\\bbranch(?:es)?\\b', '\\bcommits?\\b', '\\bcodex\\b', 'cloud sessions?', 'this session',
  'stale code', 'history (?:scrub|rewrite)', '\\bapprovals?\\b', 'the engine (?:refuses|won.t|does not|doesn.t|is stuck)',
  'board state', 'edits? (?:get |are |is )?saved', '(?:not|never|doesn.t|does not|won.t) sav(?:e|ing)',
  '(?:don.t|doesn.t|do not|does not|won.t) (?:show|load|open|play) (?:correctly|properly|at all)', '\\bcrash(?:es|ed)?\\b',
  '\\bbugs?\\b', '\\btimed? ?out\\b', 'exact error', 'error in one line', 'command fails', 'if anything fails',
  '\\bpipelines?\\b', '\\bwebhooks?\\b', '\\bendpoints?\\b', '\\bdatabase\\b', 'google drive (?:hyper)?link', 'download it directly',
  '\\b[\\w./-]+\\.(?:md|ts|tsx|js|mjs|json|ya?ml|py|sql)\\b',
].join('|'), 'i')

// A session's own working notes pasted as his words: a code span, a build result. Never his judgement of a piece,
// whatever else they mention.
const SESSION_NOTE = /`[^`\n]+`|node_modules|typechecks?\b/i

// Words of judgement: how a thing should look, read, sound or feel. Any one keeps a report in the ledger.
const TASTE_WORDS = new RegExp([
  'look(?:s|ed|ing)?\\b', 'feel(?:s|ing)?\\b', 'felt', 'visuals?', 'design', 'fonts?', 'typograph', 'colou?rs?', 'tone', 'voice',
  '\\bcopy\\b', 'premium', 'tacky', 'boring', 'hilarious', 'funny', '\\bfun\\b', 'style', 'animat', 'brand', 'aesthetic',
  'layout', 'spacing', 'music', 'audio', 'sound', 'title', 'cover', 'thumbnail', 'hook', 'story', 'angle', 'ugly',
  'beautiful', 'love', '\\blikes?\\b', 'hate', 'awful', 'terrible', 'cheap', 'cramped', 'clutter', 'clean', 'elegant',
  'intuitive', 'stunning', 'epic', 'magic', 'warm', 'playful', 'serious', 'cringe', 'lame', 'obnoxious', 'component',
  'screen', 'image', 'picture', 'photo', 'video', 'headline', 'caption', 'wording', 'phrase', 'sentence', 'writing',
  'unprofessional', 'professional', 'polish', 'stable', 'consistent', 'inconsistent', 'loading experience',
].join('|'), 'i')

export const hasProcessWords = (text: string): boolean => PROCESS_WORDS.test(text)
export const isSessionNote = (text: string): boolean => SESSION_NOTE.test(text)
export const hasTasteWords = (text: string): boolean => TASTE_WORDS.test(text)

/** Where one report belongs. Pure: the same words always sort the same way. */
export function classOfReport(body: string): ReportClass {
  if (SESSION_NOTE.test(body)) return 'not_taste'
  const process = hasProcessWords(body)
  const taste = hasTasteWords(body)
  if (process && !taste) return 'not_taste'
  if (process || hasDefectWords(body)) return 'mixed'
  return 'taste'
}

/** The incident a report leaves for the auditor, keyed so a report is filed at most once. */
export const incidentRefOf = (reportId: string): string => `taste-report:${reportId}`

// ── Krish's answers to a growth engine's proposals (src/collect/engineAmends.ts) ───────────────────────────────────

/** Bump when a rule below changes what is sorted where. Kept apart from REPORT_SORT_REV, so a change here never re-sorts
 *  the session reports. */
export const AMEND_SORT_REV = 'amends-2026-12-01'

/**
 * His No reasons that say the engine aimed at the wrong person, audience or size (Control Center's reason codes on
 * growth_engine_proposals.decided_reason_code). Who to reach is the engine's targeting, never his taste: these go to the
 * auditor. `pitch_off` is about the words and `not_now` about timing, so neither is here.
 */
export const TARGETING_REASONS: readonly string[] = ['wrong_person', 'wrong_audience', 'already_in_touch', 'too_small', 'not_my_topic']

/** The fields of an engine's action whose change is wording, design or targeting; any other field is neither (a date,
 *  a slot, a mode), so a change only there is counted and filed as nothing. Matched on the last key of a changed path. */
export const WORDING_KEYS: readonly string[] = ['subject', 'body', 'text', 'words', 'caption', 'headline', 'title', 'label', 'message', 'copy', 'hook', 'value', 'line', 'lines']
export const DESIGN_KEYS: readonly string[] = ['image', 'images', 'visual', 'visuals', 'design', 'cover', 'thumbnail', 'style', 'layout', 'font', 'colour', 'color', 'asset_ref']
export const TARGETING_KEYS: readonly string[] = ['recipient_contact_id', 'contact_id', 'recipient', 'to', 'mailbox', 'channel', 'url', 'subject_ref', 'person', 'audience', 'row', 'rank', 'buffer_channel_id']

export type AmendClass = 'wording' | 'design' | 'targeting' | 'other'

/** What one changed field of an action is, by its last key. Pure. */
export function classOfField(path: string): AmendClass {
  const key = (path.split('.').pop() ?? '').replace(/\[\d+\]$/, '').toLowerCase()
  if (WORDING_KEYS.includes(key)) return 'wording'
  if (DESIGN_KEYS.includes(key)) return 'design'
  if (TARGETING_KEYS.includes(key)) return 'targeting'
  return 'other'
}

/** The incident one engine proposal leaves for the auditor, keyed so it is filed at most once. */
export const proposalIncidentRef = (rowId: string): string => `engine-proposal:${rowId}`

// ── What is not worth judging at all (src/judge/judge.ts) ──────────────────────────────────────────────────────────

/** Bump when a rule below changes what is set aside: the judge's revision carries it (JUDGE_REV), so every row is
 *  judged again. Kept apart from REPORT_SORT_REV, so a change here never re-sorts the session reports. */
export const WORDS_RULES_REV = 'words-2026-12-30'

const plainWords = (text: string): string[] =>
  text.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9'+&]+/g, ' ').trim().split(' ').filter(Boolean)

// A yes, and the words that ride with one. Words of judgement (love, great, perfect) are not here: with something to
// point at they say what he thought of it, so the judge reads them.
const APPROVE = new Set(['yes', 'yep', 'yeah', 'yup', 'y', 'ok', 'okay', 'k', 'sure', 'agreed', 'agree', 'approve', 'approved',
  'go', 'proceed', 'continue', 'ship', 'merge', 'lgtm', 'confirm', 'confirmed', 'fine', 'correct', 'done', 'accept', 'accepted'])
const RIDES_WITH = new Set(['please', 'pls', 'thanks', 'thank', 'you', 'it', 'this', 'that', 'them', 'these', 'those', 'all',
  'both', 'now', 'then', 'and', 'the', 'with', 'for', 'me', 'ahead', 'do', 'on', 'to', 'direction', 'plan', 'approach',
  'proposal', 'draft', 'version', 'option', 'one', 'looks', 'sounds', 'good', 'works', 'let\'s', 'lets', 'just'])
const PICK = /^(?:(?:option|choice|pick|number|version|variant|go with|take|choose|let'?s go with|i'?ll take|i pick|i choose) )?(?:[a-z]|\d{1,2})(?: (?:and|or|\+|&) (?:[a-z]|\d{1,2}))*(?: please)?$/

/**
 * A bare approval or pick: "yes", "agreed", "A", "approve direction", "merge it", "looks good". It says that he said
 * yes and nothing about what he likes, so it is never taste evidence by itself. Pure, and narrow on purpose: one word
 * outside these lists and the text is read by the judge instead.
 */
export function isBareApproval(text: string): boolean {
  const words = plainWords(text)
  if (!words.length || words.length > 8) return false
  if (PICK.test(words.join(' '))) return true
  const approves = words.some(w => APPROVE.has(w)) || /^(?:looks|sounds|all) good\b/.test(words.join(' ')) || words.join(' ') === 'do it'
  return approves && words.every(w => APPROVE.has(w) || RIDES_WITH.has(w))
}

// The marks of text a machine wrote: a fenced block, a test runner's tally, a log line, a stack frame, a prompt's opening,
// a document's headings and tables, and a session's tags. None leans on a line break: the ledger keeps his words with
// their white space squashed to single spaces (clip in src/evidence.ts).
const FENCE = /```/
const TEST_TALLY = /\b\d+ (?:passed|failed|skipped|pending)\b|\bTest Files\b|(?:^|\s)(?:PASS|FAIL) +[\w./-]+\.(?:test|spec)\.\w+/
const LOG_LINE = /\[(?:INFO|WARN|ERROR|DEBUG)\]|\bnpm (?:ERR|WARN)!|\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}|Traceback \(most recent call last\)|\bat [\w.<>$]+ \([^)\s]*:\d+:\d+\)|(?:^|\s)[+-]{3} [ab]\/|(?:^|\s)> [\w@./-]+@[\d.]+ \w|(?:^|\s)\$ (?:npm|pnpm|npx|git|node|python3?|tsc|vitest|curl|cd|ls) /
const PROMPT_OPENING = /^\s*(?:you are (?:claude|chatgpt|codex|gpt)\b|you are (?:an?|the) [\w -]{0,40}\b(?:assistant|agent|expert|model|engineer|writer|editor|worker|reviewer|analyst|designer|strategist)\b|system prompt:|<(?:system|instructions|task|context)[\s>]|# (?:role|task|instructions|context)\b)/i
const SESSION_TAG = /<\/?(?:system-reminder|task-notification|command-[a-z-]+|local-command-[a-z-]+|pasted_content|function_calls)\b/
const HEADING = /(?:^|\s)#{1,4} [A-Z]/g
const TABLE_RULE = /\|\s*:?-{3,}:?\s*\|/
const CODE_SPAN = /`[^`\n]+`/g
const PATH = /(?:^|[\s(`'"])(?:\.{0,2}\/)?(?:[\w@.-]+\/)+[\w@.-]+\.(?:md|ts|tsx|js|mjs|json|ya?ml|py|sql|sh|css|html)\b|\b[\w-]+\.(?:ts|tsx|mjs|ya?ml|py|sql)\b/g
const TOOL_NAME = /\bmcp__\w+|\b[a-z]+(?:_[a-z]+){1,5}\(|\b(?:npm|pnpm|npx|git|gh|curl|psql|python3?) [a-z-]{2,}/g

/**
 * Text that is clearly not his typing: a prompt or a report pasted from another session, a test listing, a block of
 * code or log lines, or text with file paths and tool names throughout. Filed as his words, it would teach the engine
 * a machine's taste. Pure. One path or one code word in a sentence of his is not enough: the marks must run through it.
 */
export function notHisTyping(text: string): boolean {
  if (FENCE.test(text) || TEST_TALLY.test(text) || LOG_LINE.test(text) || PROMPT_OPENING.test(text) || SESSION_TAG.test(text)) return true
  if ((text.match(HEADING)?.length ?? 0) >= 2 || TABLE_RULE.test(text)) return true
  const words = text.split(/\s+/).filter(Boolean).length
  const marks = (text.match(PATH)?.length ?? 0) + (text.match(TOOL_NAME)?.length ?? 0) + (text.match(CODE_SPAN)?.length ?? 0)
  // Throughout: three or more, and at least one for every twenty-five words.
  return marks >= 3 && marks * 25 >= words
}
