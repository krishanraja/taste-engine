import { contentHash } from '../hash.ts'

// A set of rendered files proposed to another repository by one pull request, and the GitHub client that does it.
// content-engine's rejection floor uses it (src/rejection/publish.ts), and the harness job uses the client to send
// the weekly repeated-corrections reading to ai-harness (src/publish/repeats.ts).
//
// Krish's approved taste rules are no longer proposed to ai-harness (Ruling, Krish, 2026-12-07: ai-harness #340, the
// approved taste rules made public, is fine to close, now and in future). ai-harness is public, so merging one would
// publish his rules word for word; sessions read them privately, live, through Control Center's get_approved_taste.
// This supersedes "Rules arrive by PR" (Ruling, Krish, 2026-10-24) for ai-harness; test/harness.test.ts holds that
// nothing in src opens that pull request again.

export interface GitHubApi {
  /** The file's text and blob sha on a ref, or null when it does not exist there. */
  readFile(path: string, ref: string): Promise<{ text: string; sha: string } | null>
  /** Point the sync branch at the default branch's head, creating it if needed. */
  resetBranch(branch: string, base: string): Promise<void>
  writeFile(path: string, branch: string, text: string, sha: string | null, message: string): Promise<void>
  /** The number of the open pull request from the branch, or null. */
  openPull(branch: string): Promise<number | null>
  /** The pull requests from the branch that are closed, merged or not, newest first. */
  closedPulls(branch: string): Promise<Array<{ number: number; merged: boolean; body: string }>>
  createPull(branch: string, base: string, title: string, body: string): Promise<number>
  updatePull(pull: number, body: string): Promise<void>
  /** Send a repository_dispatch event. Optional: only the ai-harness client sends one (src/publish/repeats.ts). */
  dispatch?(eventType: string, payload: Record<string, unknown>): Promise<void>
}

/** The line in a pull request's body that names the exact set of files it proposes. */
export const hashLine = (hash: string): string => `Taste rules hash: ${hash}`

export interface PullFile { path: string; text: string; message: string }
export interface PullSyncResult { changed: number; written: number; pull: number | null; declined: number | null }

/**
 * Propose a set of rendered files to a repository by one pull request, the way the harness rules arrive (Ruling,
 * Krish, 2026-10-24: "Rules arrive by PR"). Nothing changes on the default branch until he merges. An open pull
 * request already holding the set is left alone, and a set he closed without merging is never proposed again: its
 * hash is in the body. Used for content-engine's rejection floor (src/rejection/publish.ts).
 */
export async function syncPull(gh: GitHubApi, opts: {
  files: PullFile[]; branch: string; base: string; write: boolean; title: string; body: (hash: string) => string
}): Promise<PullSyncResult> {
  const { files: wanted, branch, base } = opts
  const hash = contentHash(wanted.map(f => ({ path: f.path, text: f.text })))
  const onBase = await Promise.all(wanted.map(f => gh.readFile(f.path, base)))
  const changed = wanted.filter((f, i) => onBase[i]?.text !== f.text)
  const result: PullSyncResult = { changed: changed.length, written: 0, pull: null, declined: null }
  if (!changed.length || !opts.write) return result

  let pull = await gh.openPull(branch)
  if (pull !== null) {
    // The open pull request already holds exactly this set: its files are left alone, so his review is not reset every
    // morning. Only its body is written, so a pull request opened before the body named its set gains the hash line,
    // and closing it declines this set.
    const onBranch = await Promise.all(wanted.map(f => gh.readFile(f.path, branch)))
    if (wanted.every((f, i) => onBranch[i]?.text === f.text)) {
      await gh.updatePull(pull, opts.body(hash))
      return { ...result, pull }
    }
    // The set changed while the pull request is open: write the new set on top of its branch. Never reset an open pull
    // request's branch to the default branch: GitHub closes a pull request whose head equals its base, and the body
    // then named a set he never saw, so the next run read the machine's close as his decline (ai-harness #193, closed
    // 2026-11-05 05:47:21 by the reset, ruled not a decline by Krish on 2026-11-13).
    let written = 0
    for (const [i, f] of wanted.entries()) {
      if (onBranch[i]?.text === f.text) continue
      await gh.writeFile(f.path, branch, f.text, onBranch[i]?.sha ?? null, f.message)
      written++
    }
    await gh.updatePull(pull, opts.body(hash))
    return { ...result, written, pull }
  } else {
    // He closed a pull request with this same set without merging it: he declined it, so it is not opened again.
    const declined = (await gh.closedPulls(branch)).find(p => !p.merged && p.body.includes(hashLine(hash)))
    if (declined) return { ...result, declined: declined.number }
  }

  // With no pull request open, one is rebuilt from the default branch, so it always shows the whole set.
  await gh.resetBranch(branch, base)
  for (const f of changed) {
    const cur = await gh.readFile(f.path, branch)
    await gh.writeFile(f.path, branch, f.text, cur?.sha ?? null, f.message)
  }
  if (pull === null) pull = await gh.createPull(branch, base, opts.title, opts.body(hash))
  // The body names the set the pull request now holds, so closing it declines this set and no older one.
  else await gh.updatePull(pull, opts.body(hash))
  return { ...result, written: changed.length, pull }
}

/** The GitHub REST client, on a token with contents and pull request write on the harness repository only. */
export function githubApi(repo: string, token: string, fetcher: typeof fetch = fetch): GitHubApi {
  const api = `https://api.github.com/repos/${repo}`
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetcher(`${api}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    // The status only: a response body could echo file text into a public log.
    if (!res.ok && res.status !== 404) throw new Error(`harness ${method} ${path.split('?')[0]} failed: HTTP ${res.status}`)
    return res.status === 404 ? null : res.status === 204 ? {} : (await res.json()) as Record<string, any>
  }
  const owner = repo.split('/')[0]
  return {
    async readFile(path, ref) {
      const r = await call('GET', `/contents/${path}?ref=${encodeURIComponent(ref)}`)
      if (!r) return null
      return { text: Buffer.from(String(r.content ?? ''), 'base64').toString('utf8'), sha: String(r.sha) }
    },
    async resetBranch(branch, baseRef) {
      const head = await call('GET', `/git/ref/heads/${baseRef}`)
      if (!head) throw new Error(`harness base branch ${baseRef} not found`)
      const sha = head.object.sha
      const existing = await call('GET', `/git/ref/heads/${branch}`)
      if (existing) await call('PATCH', `/git/refs/heads/${branch}`, { sha, force: true })
      else await call('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha })
    },
    async writeFile(path, branch, text, sha, message) {
      await call('PUT', `/contents/${path}`, { message, branch, content: Buffer.from(text, 'utf8').toString('base64'), ...(sha ? { sha } : {}) })
    },
    async openPull(branch) {
      const r = await call('GET', `/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`)
      const list = (r as unknown as Array<{ number: number }>) ?? []
      return Array.isArray(list) ? list[0]?.number ?? null : null
    },
    async closedPulls(branch) {
      const r = await call('GET', `/pulls?state=closed&per_page=100&sort=created&direction=desc&head=${encodeURIComponent(`${owner}:${branch}`)}`)
      const list = r as unknown as Array<{ number: number; merged_at: string | null; body: string | null }> | null
      return Array.isArray(list) ? list.map(p => ({ number: Number(p.number), merged: Boolean(p.merged_at), body: String(p.body ?? '') })) : []
    },
    async createPull(branch, baseRef, title, body) {
      const r = await call('POST', '/pulls', { head: branch, base: baseRef, title, body })
      return Number(r?.number)
    },
    async updatePull(pull, body) {
      await call('PATCH', `/pulls/${pull}`, { body })
    },
    async dispatch(eventType, payload) {
      // A 404 here is a token that cannot dispatch, never a missing thing: it fails the run like any other refusal.
      const res = await fetcher(`${api}/dispatches`, { method: 'POST', headers, body: JSON.stringify({ event_type: eventType, client_payload: payload }) })
      if (!res.ok) throw new Error(`harness POST /dispatches failed: HTTP ${res.status}`)
    },
  }
}
