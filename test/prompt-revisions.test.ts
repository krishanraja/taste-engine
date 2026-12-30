import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { CUE_PROMPT_REV, CUE_SYSTEM, CueGuessSchema } from '../src/collect/feedbackCues.ts'
import { VOICE_PROMPT_REV, VOICE_SYSTEM, VoiceReadSchema } from '../src/collect/voiceFolder.ts'
import { ClaimSchema, DISTIL_PROMPT_REV, DISTIL_SYSTEM } from '../src/distil/claims.ts'
import { EXAM_PROMPT_REV, EXAM_SYSTEM, ExamSchema } from '../src/exam/exam.ts'
import { EXPLAIN_PROMPT_REV, EXPLAIN_SYSTEM, WhySchema } from '../src/explain/whys.ts'
import { contentHash } from '../src/hash.ts'
import { JUDGE_PROMPT_REV, JUDGE_SYSTEM, JudgeSchema } from '../src/judge/judge.ts'
import { FLOOR_PROMPT_REV, FloorSchema, systemFor } from '../src/rejection/distil.ts'
import { FORMAT_GROUPS, type FormatSlug } from '../src/rejection/vocab.ts'
import { SIGNAL_PROMPT_REV, SIGNAL_SYSTEM, SignalSchema } from '../src/signal/extract.ts'
import { VOCAB_REV } from '../src/signal/vocab.ts'
import { TAG_PROMPT_REV, TagSchema, tagSystemPrompt } from '../src/tag/items.ts'
import type { StyleVocab } from '../src/tag/style.ts'

// Every reading is stored with the revision of the prompt that made it. A prompt changed under its old revision puts
// two readers under one name, and nobody can tell which wording a guess came from. The distiller's wording changed
// twice (2026-10-28 and 2026-11-03) with no revision at all. Each line of KNOWN is a revision and the hash of the
// instructions and answer shape it stands for. The tagger's lists come from content-engine at run time, so a stand-in
// takes their place here.
const LISTS = Object.fromEntries(['captions', 'motion', 'transitions', 'camera', 'energy', 'script_formats', 'production_formats', 'series', 'teaches']
  .map(k => [k, [`a-${k}-id`]])) as unknown as StyleVocab

const floorPrompts = Object.entries(FORMAT_GROUPS).map(([group, formats]) =>
  systemFor(group, (group === 'everything' ? ['all'] : formats.filter(f => f !== 'other')) as FormatSlug[]))

const READERS: Record<string, { rev: string; system: unknown; schema: z.ZodType }> = {
  tagger: { rev: TAG_PROMPT_REV, system: tagSystemPrompt([], [], LISTS), schema: TagSchema },
  explain: { rev: EXPLAIN_PROMPT_REV, system: EXPLAIN_SYSTEM, schema: WhySchema },
  signals: { rev: `${SIGNAL_PROMPT_REV} ${VOCAB_REV}`, system: SIGNAL_SYSTEM, schema: SignalSchema },
  distil: { rev: DISTIL_PROMPT_REV, system: DISTIL_SYSTEM, schema: ClaimSchema },
  floor: { rev: FLOOR_PROMPT_REV, system: floorPrompts, schema: FloorSchema },
  cues: { rev: CUE_PROMPT_REV, system: CUE_SYSTEM, schema: CueGuessSchema },
  voice: { rev: VOICE_PROMPT_REV, system: VOICE_SYSTEM, schema: VoiceReadSchema },
  judge: { rev: JUDGE_PROMPT_REV, system: JUDGE_SYSTEM, schema: JudgeSchema },
  exam: { rev: EXAM_PROMPT_REV, system: EXAM_SYSTEM, schema: ExamSchema },
}

const KNOWN: ReadonlyArray<readonly [reader: string, rev: string, hash: string]> = [
  ['tagger', 'tag-v4', '29a533157ca117c7ec7c42f21fb706f7'],
  ['explain', 'explain-v3', 'f1a681b950624e4b63f3eeba8644230b'],
  ['signals', 'signals-v1 vocab-v1', '282802d64f6f18ec431554ddb2d066ef'],
  ['distil', 'distil-v3', '3b917ee2a2f74e43e9336314208fb233'],
  ['floor', 'floor-v2', 'e82d8c9a51685d816161db7a7f94bf8b'],
  ['cues', 'cues-v1', 'e2ce18fc391c511b3a666aed4ac71d91'],
  ['voice', 'voice-v1', '7abf1c5450933d5145dd74762a69aae1'],
  ['judge', 'judge-v2', '5be5159ad7d01df7537f4b4dd21a4e08'],
  ['exam', 'exam-v1', '277a5aa73fd7f06de29daedcc049f895'],
]

describe('a changed prompt takes a new revision', () => {
  it.each(Object.entries(READERS))('%s', (reader, { rev, system, schema }) => {
    const hash = contentHash({ system, shape: z.toJSONSchema(schema) })
    expect(KNOWN.some(([r, v, h]) => r === reader && v === rev && h === hash), [
      `The ${reader} prompt or answer shape is not the one recorded for ${rev} (it is now ${hash}).`,
      'Give it a new revision and add a line to KNOWN. A new tagger, signals or floor revision reads everything it covers again and costs model calls.',
      'If the change cannot alter an answer (a library that writes the same shape another way), add a second line for the same revision and say why in the commit.',
    ].join('\n')).toBe(true)
  })
})
