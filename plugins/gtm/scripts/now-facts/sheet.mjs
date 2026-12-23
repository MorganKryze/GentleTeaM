// now-facts, sheet: The project sheet and its showcase: sheet.v1 checked, its facts, --sheet, the
// sheet written under the lock.
import { statSync, lstatSync, existsSync, realpathSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync } from 'node:fs'
import { join, sep } from 'node:path'
import { SAFE, git, root, now, stories, slug, facts, mine, next, out, nul, text, small, today, kind, linked } from './core.mjs'
import { Refused, refuse, at, BAD, txt, orNull, upTo, int, list, exact, quoted, moduleOf } from './checks.mjs'
import { lockTake, LOCK, lockFree } from './lock.mjs'
import { input, written } from './card.mjs'
import { check } from './landing.mjs'
import { steps, approved, milestone } from './state.mjs'

// sheet.v1 (the sheet's A3 to A13), an allowlist from decision.v1's pieces: every key required,
// nothing else. Owner fields come from the step only, fact fields from the script only.
export const PROJECTS = ['app-mobile', 'app-web', 'infra', 'tool', 'sandbox'], STEPS = ['done', 'blocked', 'todo', 'doing']
export const SHEET = ['v', 'kind', 'headline', 'purpose', 'users', 'plan', 'decisions', 'cost', 'difficulties', 'modules', 'showcase']
export const OWNER = ['purpose', 'users', 'decisions', 'difficulties', 'showcase']
// config.yml's `project` block: `sheet` on only when it reads `on`, `kind` one of PROJECTS; each a
// two-space key and one bare word, a comment after a space allowed, nothing else on the line; a
// key given twice is no value.
export function project() {
  const got = Object.create(null)
  let inside = false
  for (const l of (small(join(root, 'config.yml')) || '').split('\n')) {
    if (/^\S/.test(l)) inside = /^project:(?: +#.*)?$/.test(l)
    const m = inside ? l.match(/^ {2}(sheet|kind): ([^\s#]+)(?: +#.*)?$/) : null
    if (m) got[m[1]] = m[1] in got ? null : m[2]
  }
  return { sheet: got.sheet === 'on', kind: PROJECTS.includes(got.kind) ? got.kind : null }
}
export const listOf = (min, max, each) => (v, f) => list(v, min, max, f).map((x, i) => each(x, `${f}[${i}]`))
export const branchName = (n) => (v, f) => { if (typeof v !== 'string') refuse(f, 'type'); if (v.length > n || !SAFE.test(v)) refuse(f, 'shape'); return v }
// A real YYYY-MM-DD, not after the run's date.
export const dated = (v, f) => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) || new Date(Date.parse(v) || 0).toISOString().slice(0, 10) !== v) refuse(f, 'shape')
  if (v > today()) refuse(f, 'range')
  return v
}
export const step = (x, g) => { const q = exact(x, ['n', 'title', 'status'], g); int(99, 1)(q.n, at(g, 'n')); orNull(q.title, at(g, 'title'), upTo(60)); if (!STEPS.includes(q.status)) refuse(at(g, 'status'), 'list'); return q }
export const PLAN = {
  branch: (v, f) => orNull(v, f, branchName(100)),
  steps: (v, f) => orNull(v, f, listOf(0, 30, step)),
  milestone: (v, f) => orNull(v, f, (m, g) => {
    const q = exact(m, ['title', 'branches'], g)
    txt(q.title, 80, at(g, 'title'))
    q.branches = listOf(1, 12, (x, h) => { const b = exact(x, ['n', 'branch', 'title'], h); int(99, 1)(b.n, at(h, 'n')); branchName(60)(b.branch, at(h, 'branch')); txt(b.title, 60, at(h, 'title')); return b })(q.branches, at(g, 'branches'))
    return q
  }),
  stories: (v, f) => orNull(v, f, (s, g) => { const q = exact(s, ['done', 'total'], g); int(1e6)(q.done, at(g, 'done')); int(1e6)(q.total, at(g, 'total')); if (q.done > q.total) refuse(at(g, 'done'), 'range'); return q }),
}
// The showcase (templates/project-sheet.md): the project shown to someone else, never the work in
// progress. A visual is a regular PNG, JPEG or WebP file under the root's reports/, no link.
export const FRAMES = ['phone', 'tablet', 'desktop', 'none']
// A stored sheet keeps a visual whose file has gone since: only a showcase handed in is checked
// against the disk, so a removed capture never blocks the sheet's later writes.
export let storedRead = false
export const imageIn = (v, f) => {
  if (typeof v !== 'string') refuse(f, 'type')
  if (!/^reports\/[^\0]+\.(png|jpe?g|webp)$/i.test(v) || v.includes('\\') || BAD.test(v) || v.split('/').some((p) => p === '..' || p === '.' || p === '')) refuse(f, 'file')
  // On disk: a regular file, its real path inside the real reports/ (a link anywhere on the way out
  // is refused, not only a link as the last part).
  if (!storedRead) try {
    const reports = realpathSync(join(root, 'reports')) + sep
    if (!lstatSync(join(root, v)).isFile() || !realpathSync(join(root, v)).startsWith(reports)) refuse(f, 'file')
  } catch (e) { if (e instanceof Refused) throw e; refuse(f, 'file') }
  return v
}
export function showcaseOf(v, f) {
  const q = exact(v, ['public', 'kicker', 'line', 'facts', 'principles', 'visuals'], f)
  if (typeof q.public !== 'boolean') refuse(at(f, 'public'), 'type')
  txt(q.kicker, 60, at(f, 'kicker'))
  txt(q.line, 200, at(f, 'line'))
  q.facts = listOf(0, 6, (x, g) => { list(x, 2, 2, g); txt(x[0], 30, `${g}[0]`); txt(x[1], 80, `${g}[1]`); return [x[0], x[1]] })(q.facts, at(f, 'facts'))
  q.principles = listOf(0, 5, (x, g) => txt(x, 120, g))(q.principles, at(f, 'principles'))
  q.visuals = listOf(0, 4, (x, g) => {
    const w = exact(x, ['frame', 'src', 'alt'], g)
    if (!FRAMES.includes(w.frame)) refuse(at(g, 'frame'), 'list')
    imageIn(w.src, at(g, 'src'))
    txt(w.alt, 120, at(g, 'alt'))
    return w
  })(q.visuals, at(f, 'visuals'))
  return q
}
export const CHECKS = {
  v: (v, f) => { if (v !== 1) refuse(f, 'list'); return v },
  kind: (v, f) => { if (v !== null && !PROJECTS.includes(v)) refuse(f, 'list'); return v },
  headline: (v, f) => orNull(v, f, upTo(140)),
  purpose: (v, f) => orNull(v, f, upTo(280)),
  users: (v, f) => orNull(v, f, upTo(280)),
  plan: (v, f) => { const p = exact(v, Object.keys(PLAN), f); for (const k of Object.keys(PLAN)) p[k] = PLAN[k](p[k], at(f, k)); return p },
  decisions: listOf(0, 6, (x, g) => { const d = exact(x, ['at', 'text', 'by'], g); dated(d.at, at(g, 'at')); txt(d.text, 200, at(g, 'text')); if (!['owner', 'gtm'].includes(d.by)) refuse(at(g, 'by'), 'list'); return d }),
  cost: (v, f) => { const c = exact(v, ['tokens', 'seconds', 'dollars'], f); orNull(c.tokens, at(f, 'tokens'), int(1e12)); orNull(c.seconds, at(f, 'seconds'), int(1e9)); if (c.dollars !== null) refuse(at(f, 'dollars'), 'list'); return c },
  difficulties: listOf(0, 6, (x, g) => { const d = exact(x, ['k', 'text', 'src'], g); txt(d.k, 20, at(g, 'k')); txt(d.text, 200, at(g, 'text')); txt(d.src, 120, at(g, 'src')); return d }),
  modules: listOf(0, 8, moduleOf),
  showcase: (v, f) => orNull(v, f, showcaseOf),
}
// A sheet checked whole, as stored, or the step's input: owner fields only, at least one, a fact
// field given refusing as `set`. A stored sheet without `showcase` reads it as null. Returns a fresh
// copy, keys in the table's order.
export function sheetOf(v, stored) {
  if (stored && v !== null && typeof v === 'object' && !Array.isArray(v) && !Object.hasOwn(v, 'showcase')) v = { ...v, showcase: null }
  if (!stored) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) refuse('', 'type')
    const fact = SHEET.find((k) => !OWNER.includes(k) && Object.hasOwn(v, k))
    if (fact !== undefined) refuse(fact, 'set')
    if (Object.keys(v).some((k) => !OWNER.includes(k))) refuse('', 'unknown')
  }
  const keys = stored ? SHEET : OWNER.filter((k) => Object.hasOwn(v, k))
  if (!keys.length) refuse('', 'missing')
  const s = exact(v, keys, '')
  storedRead = stored
  try { for (const k of keys) s[k] = CHECKS[k](s[k], k) } finally { storedRead = false }
  return s
}
// This slug's spend (A5): the sums of its progress lines' `<n> s` segments and of the `<n>k`
// segment right after each; a `?` segment, a seconds segment off `<n> s` or one not followed by
// `<n>k` makes that sum null, never smaller; no slug or no progress file, both null.
export function spend() {
  const t = mine ? small(join(root, 'reports', slug, 'progress.md')) : null
  let tokens = t === null ? null : 0, seconds = tokens
  for (const l of (t || '').split('\n').filter((x) => x.startsWith('- '))) {
    const segs = l.slice(2).split(' · ')
    segs.forEach((x, i) => {
      if (x === '?') { tokens = seconds = null; return }
      if (!/ s$/.test(x)) return
      seconds = seconds !== null && /^\d{1,9} s$/.test(x) ? seconds + parseInt(x, 10) : null
      tokens = tokens !== null && /^\d{1,9}k$/.test(segs[i + 1] || '') ? tokens + parseInt(segs[i + 1], 10) * 1000 : null
    })
  }
  return { tokens: tokens !== null && tokens <= 1e12 ? tokens : null, seconds: seconds !== null && seconds <= 1e9 ? seconds : null, dollars: null }
}
// The fact fields (A3 to A5): each null when unknown or off its shape; texts cut as the state's.
export function factsOf() {
  const fit = (check, v) => { try { return check(v, '') } catch (e) { if (e instanceof Refused) return null; throw e } }
  const m = mine ? approved() : null, rows = stories.filter((x) => x.type !== 'epic')
  return { kind: project().kind, cost: spend(), plan: {
    branch: mine ? fit(PLAN.branch, nul(out.branch)) : null,
    steps: mine ? fit(PLAN.steps, steps()) : null,
    milestone: m && fit(PLAN.milestone, { title: text((m.t.match(/^# (.+)$/m) || [])[1], 80), branches: m.heads.map((h) => ({ n: +h[1], branch: h[2], title: text(h[3], 60) })) }),
    stories: existsSync(join(root, 'backlog.md')) ? fit(PLAN.stories, { done: rows.filter((x) => x.status === 'done').length, total: rows.filter((x) => x.status !== 'dropped').length }) : null,
  } }
}
// The step (stepping) or the rewrite after the state (A2, A6 to A9): exit 3 before anything when
// the sheet cannot be written safely; then the owner fields of the old sheet, read as an excerpt's
// file is (no link, at most 1 MiB, UTF-8) and which must pass the check, the step's given fields
// over them, the fact fields recomputed, the whole checked again and written by a rename. The step
// prints one line {written, field, why}; any error refuses. The step reads its input first; then,
// from the read of the old sheet to the rename, it holds sheet.json.lock, made exclusively, so a
// step and a rewrite never put back each other's old owner fields: the step waits for it up to a
// second, the rewrite not at all, then exit 3. A stale lock is reclaimed once first (lockFree).
export function sheet(stepping) {
  const file = join(root, 'sheet.json')
  const no1 = (field, why) => { console.log(JSON.stringify({ written: false, field: field || '.', why })); return 1 }
  const no3 = (why) => { console.error(`now-facts.mjs: sheet not written: ${why}`); return 3 }
  if (stepping && !project().sheet) return no1('', 'off')
  let folder = false
  try { folder = statSync(root).isDirectory() } catch {}
  if (!folder) return no3('the root is not a folder')
  if (linked(root) || linked(process.cwd())) return no3('a linked worktree')
  if (![null, 'file'].includes(kind(file))) return no3('sheet.json is not a file')
  if (git(root, ['ls-files', '--error-unmatch', '--', 'sheet.json']) !== null) return no3('tracked by git')
  const given = stepping ? input() : {}, lock = `${file}.lock`
  let ino = null
  for (let tries = stepping ? 20 : 1, reclaims = 1; ; ) {
    try { if ((ino = lockTake(lock)) !== null) break } catch { return no3('the write failed, the old sheet left as it is') }
    if (reclaims && lockFree(lock)) { reclaims--; continue }
    if (--tries === 0) return no3(`sheet.json.lock is held; reclaimed once ${LOCK / 1000} s old, or remove it by hand when no run writes the sheet`)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
  }
  try { return held(stepping, given, file, no1, no3) } finally { try { if (lstatSync(lock).ino === ino) unlinkSync(lock) } catch {} }
}
export function held(stepping, given, file, no1, no3) {
  let next
  try {
    let old = null
    if (kind(file) === 'file') try { old = sheetOf(JSON.parse(quoted('sheet.json', '')), true) } catch { return stepping ? no1('', 'stored') : no3('sheet.json fails the check, left as it is') }
    if (given === undefined) refuse('', 'json')
    const o = { purpose: null, users: null, decisions: [], difficulties: [], showcase: null, ...(old && Object.fromEntries(OWNER.map((k) => [k, old[k]]))), ...(stepping ? sheetOf(given, false) : {}) }
    const f = factsOf()
    next = sheetOf({ v: 1, kind: f.kind, headline: null, purpose: o.purpose, users: o.users, plan: f.plan, decisions: o.decisions, cost: f.cost, difficulties: o.difficulties, modules: [], showcase: o.showcase }, true)
  } catch (e) {
    if (!stepping) return no3(e instanceof Refused ? `${e.field || '.'} off its shape` : 'an error in the check')
    return no1(e instanceof Refused ? e.field : '', e instanceof Refused ? e.why : 'error')
  }
  const tmp = `${file}.${process.pid}.tmp`
  let fd = null, made = false
  try {
    fd = openSync(tmp, 'wx'); made = true
    writeFileSync(fd, `${JSON.stringify(next, null, 2)}\n`); closeSync(fd); fd = null
    renameSync(tmp, file)
  } catch {
    if (fd !== null) try { closeSync(fd) } catch {}
    if (made) try { unlinkSync(tmp) } catch {}
    return no3('the write failed, the old sheet left as it is')
  }
  if (stepping) console.log(JSON.stringify({ written: true, field: null, why: null }))
  return 0
}
