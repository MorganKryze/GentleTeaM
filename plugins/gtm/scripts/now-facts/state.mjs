// now-facts, state: The state for a program: the plan steps, the open card, the milestone, the
// mandate, state.json written, --copy.
import { readFileSync, readdirSync, lstatSync, fstatSync, existsSync, writeFileSync, appendFileSync, renameSync, unlinkSync, openSync, closeSync, mkdirSync, constants } from 'node:fs'
import { join, relative } from 'node:path'
import { LABEL, LONG, label, git, root, now, slug, ledger, runs, facts, mine, story, epic, phase, eta, running, others, out, nul, text, small, sha, today, kind, linkedWhy, trackedWhy } from './core.mjs'
import { mandate } from './mandate.mjs'
import { decision, written } from './card.mjs'
import { landed } from './landing.mjs'

// Steps: done (CLEAN, GATED), blocked (BLOCKED, OPEN), in delivery the first other one doing (a
// running task has no progress line yet), the rest todo; a PAUSED task is todo while paused.
export function steps() {
  if (!mine) return null
  if (!mine.plan) return []
  const heads = [...readFileSync(join(root, 'plans', mine.plan), 'utf8').matchAll(/^### Task (\d+)\b:?(.*)$/gm)]
  if (!heads.length) return null
  let started = phase !== 'delivery'
  return heads.map(([, n, title]) => {
    const w = mine.status[`t${+n}`]
    let status = /^(CLEAN|GATED)$/.test(w) ? 'done' : /^(BLOCKED|OPEN)$/.test(w) ? 'blocked' : 'todo'
    if (status === 'todo' && !started) { status = 'doing'; started = true }
    return { n: +n, title: text(title.replace(/\s*\[P\]\s*$/, ''), LABEL), status }
  })
}
// The card in reports/<slug>/waiting.json (A14, A15): shown only while it passes the writer's own
// check, is of the --waiting kind and is not answered; a task's card (`<slug>-<kind>-t<n>`) only for
// that --waiting task (`2`, `t2` and `02` read as 2), or with no task given, on its kind alone.
// Any other file keeps the kind and task alone.
export function card() {
  const { kind, task } = out.waiting
  const none = { kind: nul(kind), task: nul(task), question: null, options: null, costIfWrong: null, card: null }
  let c = null
  try { c = slug === '?' ? null : decision(JSON.parse(small(join(root, 'reports', slug, 'waiting.json'))), slug, true) } catch { return none }
  if (!c || c.kind !== kind || c.answer !== null) return none
  const t = /-t(\d+)$/.exec(c.id)
  const n = /^t?(\d+)$/i.exec(String(task))
  if (t && n && Number(n[1]) !== Number(t[1])) return none
  const r = c.recommendation
  return { ...none, question: text(c.question, LONG), options: c.options.map((o) => ({ label: text(o.label, LABEL), recommended: r !== null && o.key === r.option })),
    costIfWrong: r === null ? null : text(r.costIfWrong, LONG), card: `reports/${slug}/waiting.json` }
}
// The latest approved milestone (by file name) with a `## <n>. `<branch>`: <title>` heading for
// this branch: its text, those headings and this branch's, or null.
export function approved() {
  const dir = join(root, 'specs')
  if (out.branch === '?' || !existsSync(dir)) return null
  for (const f of readdirSync(dir).filter((x) => x.endsWith('-milestone.md')).sort().reverse()) {
    const t = small(join(dir, f)) || ''
    if (!/^>.*\bStatus: approved\b/m.test(t)) continue
    const heads = [...t.matchAll(/^## (\d+)\. `([^`]+)`: (.+)$/gm)], h = heads.find((m) => m[2] === out.branch)
    if (h) return { t, heads, h }
  }
  return null
}
// The state's milestone: { n, of: its number of such headings, title }.
export const milestone = () => { const m = approved(); return m && { n: +m.h[1], of: m.heads.length, title: text(m.h[3], LABEL) } }
// Default rulings: `- <YYYY-MM-DD> · <slug> · ruling · default: ` lines of this slug exactly.
export const DEFAULT = /^- \d{4}-\d\d-\d\d · ([a-z0-9-]+) · ruling · default: /
export const defaults = (s) => ledger.split('\n').filter((l) => (l.match(DEFAULT) || [])[1] === s).length
export const state = () => ({
  v: 1, updated: out.updated, slug: nul(out.slug), branch: nul(out.branch), epic: out.epic || null, phase: nul(out.phase), steps: steps(), task: nul(out.task),
  eta: runs.length ? { clock: out.eta.clock, minutes: nul(out.eta.minutes), measured: runs.length } : { clock: null, minutes: null, measured: 0 },
  running: nul(out.running), others: nul(out.others), waiting: out.waiting ? card() : null, milestone: milestone(), story: (story && story.label) || null,
  mandate: mine ? (({ valid, done, stops }) => (valid ? { done, stops } : null))(mandate(slug)) : null, defaults: mine ? defaults(slug) : 0, landing: mine ? landed(slug) : null,
})
// Written only in the main checkout, never over a tracked file or one that is not a state; the old
// file is replaced by a rename, so a reader sees one whole file, and no temporary file stays.
export function write(file) {
  const no = (why) => { console.error(`now-facts.mjs: state not written: ${why}`); return 3 }
  { const why = linkedWhy(); if (why) return no(why) }
  { const why = trackedWhy('state.json'); if (why) return no(why) }
  let there = true
  try { lstatSync(file) } catch { there = false }
  if (there) {
    let old = null
    try { old = JSON.parse(small(file)) } catch {}
    // A state: an object with an integer `v` and the keys every version holds; a user's own JSON
    // with a `v` is left alone.
    if (!old || typeof old !== 'object' || Array.isArray(old) || !Number.isInteger(old.v) || !['updated', 'slug', 'branch', 'phase'].every((k) => Object.hasOwn(old, k))) return no('not a state file')
  }
  const tmp = `${file}.${process.pid}.tmp`
  // Made from the exclusive open on, so a write that fails after it (a full disk) is removed too.
  let fd = null, made = false
  try {
    fd = openSync(tmp, 'wx'); made = true
    writeFileSync(fd, `${JSON.stringify(state(), null, 2)}\n`); closeSync(fd); fd = null
    renameSync(tmp, file); return null
  } catch {
    if (fd !== null) try { closeSync(fd) } catch {}
    if (made) try { unlinkSync(tmp) } catch {}
    return no('the write failed')
  }
}
// --copy: the given file read once (a regular file of at most 1 MiB, else `unreadable`, nothing
// written); the ledger, which must exist, opened for append first, so a ledger that cannot take the
// record leaves the old file in place; the mandate file replaced by a rename, never through a link or
// over a non-file; then the record appended; then the check against the ledger as written.
export function copy(s, from) {
  const no = (why) => { console.error(`now-facts.mjs: mandate not copied: ${why}`); return 3 }
  let buf = null, fd = null
  try {
    fd = openSync(from, constants.O_RDONLY | constants.O_NONBLOCK)
    const st = fstatSync(fd)
    if (st.isFile() && st.size <= 1 << 20) buf = readFileSync(fd)
  } catch {} finally { if (fd !== null) try { closeSync(fd) } catch {} }
  if (buf === null) { console.log(JSON.stringify({ valid: false, source: 'file', why: 'unreadable', budget: null })); return 0 }
  const led = join(root, 'ledger.md'), dir = join(root, 'reports', s), file = join(dir, 'mandate.md')
  if (kind(led) !== 'file') return no('no ledger.md')
  for (const [d, k] of [[join(root, 'reports'), 'dir'], [dir, 'dir'], [file, 'file']]) if (![null, k].includes(kind(d))) return no(`${relative(root, d)} is not a ${k === 'dir' ? 'folder' : 'file'}`)
  let lfd = null, end = null
  try { lfd = openSync(led, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW); end = readFileSync(led) } catch {
    if (lfd !== null) try { closeSync(lfd) } catch {}
    return no('the ledger write failed')
  }
  const tmp = `${file}.${process.pid}.tmp`
  let out = null, made = false
  try {
    mkdirSync(dir, { recursive: true })
    out = openSync(tmp, 'wx'); made = true
    writeFileSync(out, buf); closeSync(out); out = null
    renameSync(tmp, file)
  } catch {
    if (out !== null) try { closeSync(out) } catch {}
    if (made) try { unlinkSync(tmp) } catch {}
    try { closeSync(lfd) } catch {}
    return no('the write failed')
  }
  try { appendFileSync(lfd, `${end.length && end[end.length - 1] !== 0x0a ? '\n' : ''}- ${today()} · ${s} · ruling · mandate: sha256 ${sha(buf)}\n`) } catch {
    console.error('now-facts.mjs: mandate copied without its record: the ledger write failed'); return 3
  } finally { try { closeSync(lfd) } catch {} }
  const { valid, source, why, budget } = mandate(s, readFileSync(led, 'utf8'))
  console.log(JSON.stringify({ valid, source, why, budget }))
  return 0
}
