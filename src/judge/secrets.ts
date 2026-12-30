// Secret-shaped text never reaches a judgement. These are the secret-guard patterns of the chat backstop
// (scripts/taste_backstop.py, SECRETS), in the same order with the same masks; test/judge-rules.test.ts fails when the
// two lists drift apart. Anything shaped like a key, a token, an address or a long number is replaced.

export const SECRET_PATTERNS: ReadonlyArray<readonly [pattern: RegExp, mask: string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----/gs, '[private key]'],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g, '[key]'],
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g, '[key]'],
  [/\bgen1_[A-Za-z0-9_-]{8,}\b/g, '[key]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, '[key]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[key]'],
  [/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[key]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[token]'],
  [/\b[Bb]earer\s+[A-Za-z0-9._~+/=-]{12,}/g, 'Bearer [token]'],
  [/\b(?:api[_-]?key|token|secret|password|passwd|pwd)\s*[:=]\s*\S+/gi, '[credential]'],
  [/\b[A-Fa-f0-9]{32,}\b/g, '[hex]'],
  [/\b[A-Za-z0-9+/]{40,}={0,2}/g, '[blob]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/(?<!\w)\+?\d[\d ().-]{8,}\d/g, '[number]'],
  [/https?:\/\/\S*[?&](?:token|key|sig|signature|code|auth)=\S*/gi, '[signed link]'],
]

/** The masks that stand for a credential. A reference (an id, a path, a link) is a number or a hash by nature, so only
 *  these are taken out of one: scrubbing its digits would leave an id nobody can follow. */
const CREDENTIAL_MASKS = new Set(['[private key]', '[key]', '[token]', 'Bearer [token]', '[credential]', '[signed link]'])

/** The text with every secret-shaped run replaced by its mask. */
export function scrub(text: string): string {
  let out = text
  for (const [pattern, mask] of SECRET_PATTERNS) out = out.replace(pattern, mask)
  return out
}

/** Whether the text holds anything secret-shaped. A phrase kept as his words cannot be masked (it would no longer be
 *  his words), so one that holds a secret is dropped whole. */
export function hasSecret(text: string): boolean {
  return scrub(text) !== text
}

/** A link, path or id with credentials taken out and its own digits left alone. */
export function scrubRef(text: string): string {
  let out = text
  // The signed link first: its own token would otherwise be masked piecemeal and the address left behind.
  for (const [pattern, mask] of [...SECRET_PATTERNS].reverse()) if (CREDENTIAL_MASKS.has(mask)) out = out.replace(pattern, mask)
  return out
}
