import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { isBareApproval, notHisTyping } from '../src/collect/reportSort.ts'
import { SECRET_PATTERNS, hasSecret, scrub, scrubRef } from '../src/judge/secrets.ts'

// The fixed rules that settle a row before any model reads it, and the secret patterns nothing gets past. Every line
// here is invented: nothing is anything Krish typed, and every key-shaped string is made up.

describe('a bare approval or pick', () => {
  it.each(['yes', 'Yes.', 'agreed', 'A', 'b', '2', 'option B', 'go with 3', '1 and 3', 'Approve direction', 'approved', 'merge it',
    'ok do it', 'Yes please, go ahead', 'looks good', 'sounds good to me', 'LGTM', 'ship it', 'do it', 'go', 'fine with me',
    'OK thanks', 'yes, approve the plan', 'Confirmed 👍'])('%s says yes and nothing else', text => {
    expect(isBareApproval(text)).toBe(true)
  })

  it.each([
    'yes but make the title bigger',
    'no',
    'love it',
    'the cover is too busy',
    'approve the direction, but never use that green again',
    'good',
    'yes yes yes yes yes yes yes yes yes',
    'agreed, the hook is the best part of the whole thing',
    '',
  ])('%s is read by the judge instead', text => {
    expect(isBareApproval(text)).toBe(false)
  })
})

describe('text that is clearly not his typing', () => {
  it.each([
    ['a pasted prompt', 'You are an expert video editor. Your task is to review the cut and return a list of fixes.'],
    ['a prompt that names its model', 'You are Claude, working in a repository. Read the spec and report back.'],
    ['a test listing', 'Test Files 49 passed | 1 skipped (50) Tests 664 passed | 3 skipped (667)'],
    ['a test tally', 'ran the suite and got 12 passed and 3 failed on the second go'],
    ['a fenced block', 'here it is ```const cap = 3``` as written'],
    ['a log line', '2026-11-02T09:14:07 [INFO] collect seen=12 written=4'],
    ['a stack frame', 'TypeError: nope at resolveClaim (src/distil/claims.ts:82:11) at distil (src/distil/claims.ts:140:5)'],
    ['a command and its output', '$ pnpm test > engine@0.1.0 test'],
    ['a report with headings', '## Summary The run finished. ## Next steps Ask the owner.'],
    ['a table', '| Stage | When | |---|---| | collect | daily |'],
    ['a session tag', 'before <system-reminder>keep going</system-reminder> after'],
    ['paths and tool names throughout', 'Updated src/cli.ts and src/log.ts, ran pnpm typecheck, then called report_activity( with the link.'],
  ])('%s', (_what, text) => {
    expect(notHisTyping(text)).toBe(true)
  })

  it.each([
    'the cover is too busy, I want one image and five words at most',
    'you are the reason these captions are still misaligned',
    'never put a question mark in a title again',
    'the font in the thumbnail looks cheap next to the one in cover.png',
    'I said this on 3 November and nothing changed, the pacing still drags in the middle',
    'make it feel like the #1 show in its lane',
  ])('his own words stay his: %s', text => {
    expect(notHisTyping(text)).toBe(false)
  })
})

describe('secret-shaped text', () => {
  it('uses the chat backstop\'s patterns, in the same order with the same masks', () => {
    const py = readFileSync('scripts/taste_backstop.py', 'utf8')
    const block = py.slice(py.indexOf('SECRETS = ['), py.indexOf(']\n', py.indexOf('SECRETS = [')))
    const masks = [...block.matchAll(/, '(\[[a-z ]+\]|Bearer \[token\])'\),?\s*$/gm)].map(m => m[1])
    expect(masks.length).toBe(15)
    expect(SECRET_PATTERNS.map(([, mask]) => mask)).toEqual(masks)
  })

  const KEY = `sk-${'a1B2'.repeat(6)}`
  it('masks a key, a token, an address and a long number in a line a person reads', () => {
    expect(scrub(`use ${KEY} for it`)).toBe('use [key] for it')
    expect(scrub('password: hunter2-not-real')).toBe('[credential]')
    expect(scrub('write to someone@example.org or ring +44 20 7946 0958')).toBe('write to [email] or ring [number]')
    expect(scrub('the cover is too busy')).toBe('the cover is too busy')
  })

  it('says when a phrase holds one, so the phrase is dropped whole and never masked as his words', () => {
    expect(hasSecret(`paste ${KEY} here`)).toBe(true)
    expect(hasSecret('the hook lands in the first second')).toBe(false)
  })

  it('takes a credential out of a link and leaves an id\'s own digits alone', () => {
    expect(scrubRef('piece:0b0c1d2e-1111-2222-3333-444455556666')).toBe('piece:0b0c1d2e-1111-2222-3333-444455556666')
    expect(scrubRef('https://example.org/file?token=abcdef123456')).toBe('[signed link]')
    expect(scrubRef(`docs/${KEY}/page`)).toBe('docs/[key]/page')
  })
})
