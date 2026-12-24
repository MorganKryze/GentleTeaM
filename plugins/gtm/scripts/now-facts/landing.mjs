// now-facts, landing: The landing: config.yml, the standing go lines, the risky paths, the class
// check, --landing.
import { writeFileSync, renameSync, unlinkSync, openSync, closeSync, mkdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { safe, git, HOLDS, CLASSES, passed, root, now, repo, branchOf, facts, out, small, kind, unfenced, linked } from './core.mjs'
import { at } from './checks.mjs'
import { written } from './card.mjs'

// config.yml read line by line: the top-level `stealth` and the `git` block's keys, each a bare
// word after `<key>: `, a comment after a space allowed; any other spelling is no value.
export function config() {
  const top = {}, gitKeys = {}
  let inGit = false
  for (const l of (small(join(root, 'config.yml')) || '').split('\n')) {
    if (/^\S/.test(l)) inGit = /^git:(?: +#.*)? *$/.test(l)
    const m = l.match(/^( {2})?([a-z_]+): +([^\s#]+)(?: +#.*)? *$/)
    if (m && m[1]) { if (inGit) gitKeys[m[2]] = m[3] } else if (m) top[m[2]] = m[3]
  }
  return { push: gitKeys.push, base: gitKeys.base, stealth: top.stealth === 'on' }
}
// team.md's `## Gates` lines, fences blanked; a link or an unreadable file has none.
export const gates = () => ((unfenced(small(join(root, 'team.md'))) || '').match(/^## Gates[ \t]*\n([\s\S]*?)(?=^#{1,2} |(?![\s\S]))/m) || [, ''])[1].split('\n')
// A standing go line (A1): its class, its paths regex, its proofs, why and when, exactly.
export const LINE = /^- standing go: ([a-z][a-z0-9-]*) · paths `([^`]+)` · proofs ([a-z][a-z0-9-]*(?:, [a-z][a-z0-9-]*)*) · why: ([^ ·\n](?:(?! · )[^\n])*(?<! )) · (\d{4}-\d\d-\d\d)$/
// The valid lines, a map with no prototype from class to regex: a line that misses the shape voids
// them all; a class the check does not hold, a proof list other than the class's, a regex that
// fails or a class named twice voids that class (A2, A25).
export function standing() {
  const got = Object.create(null), bad = new Set()
  for (const l of gates().filter((x) => x.startsWith('- standing go:'))) {
    const m = l.match(LINE)
    if (!m) return Object.create(null)
    let re = null
    try { re = new RegExp(m[2]) } catch {}
    if (!Object.hasOwn(CLASSES, m[1]) || m[3] !== CLASSES[m[1]].proofs.join(', ') || !re || m[1] in got) bad.add(m[1])
    got[m[1]] = re
  }
  for (const c of bad) delete got[c]
  return got
}
// The proofs a landing of class c lists (A10): the check's, the class's, then `footprint` in stealth.
export const proofsOf = (c, stealth) => [...new Set(['paths', 'clean', ...CLASSES[c].proofs, ...(stealth ? ['footprint'] : [])])].map((name) => ({ name, result: HOLDS[name] === 'merger' ? 'due' : 'pass' }))
// The Gates risky paths: a regex that fails makes every path risky.
export function riskyPaths() {
  const r = gates().find((l) => l.startsWith('- replay risky tasks:'))
  const res = [...((r || '').match(/ · risky paths (.*?) · why/)?.[1] || '').matchAll(/`([^`]+)`/g)].map((m) => m[1])
  try { const rx = res.map((x) => new RegExp(x)); return (p) => rx.some((x) => x.test(p)) } catch { return () => true }
}
// The main checkout's head, the full sha, or null.
export const head = () => { const h = (repo && git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD']) || '').trim(); return /^[0-9a-f]{40}$/.test(h) ? h : null }
// `git.base` is a branch name, read as refs/heads/<base> only: no `~ ^ : @`, space, `..` or
// leading `-`, so no revision expression can move the merge base.
export const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/
// The check (A7 to A10) of slug s on the main checkout as it is, with the proofs ship held: a
// refusal { why, file?, proof? }, else { class, head, proofs }. It writes nothing. A branch other
// than the one the state names for the slug is refused as `base`, so a landing never names
// another's head.
export function check(given, s) {
  const cfg = config(), lines = standing()
  if (cfg.push !== 'standing') return { why: 'setting' }
  if (!Object.keys(CLASSES).some((k) => lines[k])) return { why: 'line' }
  const branch = repo && (git(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD']) || '').trim()
  // HEAD read once: every later git call takes this sha, and HEAD must still be it after them.
  const ref = `refs/heads/${cfg.base}`, at = head()
  const fork = at && branch && branch === branchOf(s) && BRANCH.test(cfg.base || '') && branch !== cfg.base && git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) !== null ? (git(repo, ['merge-base', ref, at]) || '').trim() : ''
  if (!fork) return { why: 'base' }
  if (git(repo, ['status', '--porcelain', '-z', '--untracked-files=all']) !== '') return { why: 'dirty' }
  // Every submodule change listed, whatever .gitmodules or the git config says to ignore.
  const raw = git(repo, ['diff', '--raw', '-z', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', fork, at])
  if (raw === null) return { why: 'base' }
  if (head() !== at) return { why: 'moved' }
  const parts = raw.split('\0'), files = []
  // Each path's mode in the tree at the head, from ls-tree: a link, a submodule or an executable
  // is never 100644.
  const tree = new Map((git(repo, ['ls-tree', '-r', '-z', at, '--', 'docs']) || '').split('\0').filter(Boolean).map((e) => [e.slice(e.indexOf('\t') + 1), e.split(' ')[0]]))
  for (let i = 0; i + 1 < parts.length; i += 2) { const [, mode, , , status] = parts[i].split(' '); files.push({ mode, status, path: parts[i + 1], tree: tree.get(parts[i + 1]) }) }
  if (!files.length) return { why: 'empty' }
  const risky = riskyPaths(), signed = Object.keys(CLASSES).filter((k) => lines[k])
  const out = (c) => files.find((f) => !CLASSES[c].takes(f) || !lines[c].test(f.path) || risky(f.path))
  const c = signed.find((k) => !out(k))
  if (!c) return { why: 'class', file: safe(out(signed[0]).path) }
  const proofs = proofsOf(c, cfg.stealth), missing = proofs.find((p) => HOLDS[p.name] === 'ship' && !given.includes(p.name))
  if (missing) return { why: 'proof', proof: missing.name }
  return { class: c, head: at, proofs }
}
// The state's landing (A12): the file while its shape is exact and the check, run again now with
// the ship proofs it records, gives the same class, head and proofs; a forged or stale file is null.
export function landed(s) {
  let l = null
  try { l = JSON.parse(small(join(root, 'reports', s, 'landing.json'))) } catch { return null }
  if (!l || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).join() !== 'class,head,proofs' || !Array.isArray(l.proofs)) return null
  let v = null
  try { v = check(l.proofs.filter((p) => p && HOLDS[p.name] === 'ship' && p.result === 'pass').map((p) => p.name), s) } catch { return null }
  return !v.why && v.class === l.class && v.head === l.head && JSON.stringify(v.proofs) === JSON.stringify(l.proofs) ? { class: l.class, head: l.head, proofs: l.proofs } : null
}
// --landing: exit 3 before anything when it could not write or delete safely; otherwise one line,
// the landing written or the slug's old one deleted, an error in the check included (fail closed).
export function land(s) {
  const no3 = (why) => { console.error(`now-facts.mjs: landing not written: ${why}`); return 3 }
  const dir = join(root, 'reports', s), file = join(dir, 'landing.json')
  if (linked(root) || linked(process.cwd())) return no3('a linked worktree')
  for (const [d, k] of [[join(root, 'reports'), 'dir'], [dir, 'dir'], [file, 'file']]) if (![null, k].includes(kind(d))) return no3(`${relative(root, d)} is not a ${k === 'dir' ? 'folder' : 'file'}`)
  if (git(root, ['ls-files', '--error-unmatch', '--', relative(root, file)]) !== null) return no3('tracked by git')
  const drop = () => { if (kind(file) === 'file') unlinkSync(file) }
  let v
  try { v = check(passed, s) } catch { v = { why: 'error' } }
  if (v.why) {
    try { drop() } catch { return no3('the old landing could not be deleted') }
    console.log(JSON.stringify({ landing: false, class: null, head: null, why: v.why, file: v.file ?? null, proof: v.proof ?? null }))
    return 0
  }
  const tmp = `${file}.${process.pid}.tmp`
  let fd = null, made = false
  try {
    mkdirSync(dir, { recursive: true })
    fd = openSync(tmp, 'wx'); made = true
    writeFileSync(fd, `${JSON.stringify(v)}\n`); closeSync(fd); fd = null
    renameSync(tmp, file)
  } catch {
    if (fd !== null) try { closeSync(fd) } catch {}
    if (made) try { unlinkSync(tmp) } catch {}
    try { drop() } catch {}
    return no3('the write failed, the old landing deleted')
  }
  console.log(JSON.stringify({ landing: true, class: v.class, head: v.head, why: null, file: null, proof: null }))
  return 0
}
