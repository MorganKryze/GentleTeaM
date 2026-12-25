// now-facts, core: The arguments, the shared readers and the facts: the backlog, the ledger, the
// progress lines, the run view (out).
import { readFileSync, readdirSync, statSync, lstatSync, existsSync, realpathSync } from 'node:fs'
import { join, basename, resolve, relative, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

export const SAFE = /^[A-Za-z0-9._/-]+$/
export const WINDOW = 5, EVENTS = 3, LABEL = 60, LONG = 200, OPTIONS = 9, STOPPED = 2
// Event words: one SAFE token, or a status phrase from this closed list; any other text prints `?`.
export const PHRASES = ['re-review ready', 'second re-review ready']
export const PHASES = ['mockups', 'spec', 'plan', 'delivery', 'final review', 'correction', 'go', 'shipped']
// A `ci` line's class, verdict and action: closed lists (templates/runner.md); any other is unknown.
export const CI = { class: ['os', 'config', 'resources', 'timing', 'infra'], verdict: ['local', 'reproduced', 'flaky', 'not reproduced', 'not reproduced (gap)', 'not reproduced (cap)', 'none'],
  action: ['round', 'quarantine', 'rerun', 'hand', 'wait', 'config'] }
export const safe = (s) => (typeof s === 'string' && SAFE.test(s) ? s : '?')
// Invisible characters go too: default-ignorable ones (variation selectors, fillers), private use
// and the braille blank, so a label cannot hide text or look empty.
export const label = (s, n = LABEL) => [...s.replace(/[\x00-\x1f\x7f-\x9f\p{Cf}\p{Default_Ignorable_Code_Point}\p{Co}\u2028\u2029\u2800]/gu, '').trim()].slice(0, n).join('')
export const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null)
export const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : null)
// Optional locks off: git status then never takes index.lock nor rewrites a tree's index. Replace
// refs, grafts and the commit-graph off, so none rewrites a commit or its parents. A commit object
// rewritten under its own name still can: the merger's diff, in a clone fetched over a transport,
// is the bound.
export const git = (cwd, args) => { try { return execFileSync('git', ['--no-optional-locks', '--no-replace-objects', '-c', 'core.commitGraph=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_GRAFT_FILE: '/dev/null' } }) } catch { return null } }
export const round = (x) => Math.round(x * 10) / 10
export const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

// Usage errors exit 2: an unknown flag, a flag without its value, no --root, a --now or --since
// that is not a date-time.
export const FLAGS = ['root', 'slug', 'now', 'waiting', 'running', 'since', 'state', 'mandate', 'copy', 'landing', 'proofs', 'card', 'answer', 'id', 'asked', 'sheet']
export const usage = () => { console.error('usage: now-facts.mjs --root <dir> [--slug <s>] [--now <ISO>] [--waiting <kind>[,<task>]] [--running <kind>,<name>,<ISO>[,<worktree>]]... [--since <ISO>] [--state <root>/state.json] [--mandate <slug> [--copy <file>]] [--landing <slug> [--proofs <names>]] [--card <slug> | --answer <slug> --id <card id> --asked <instant>] [--sheet <root>/sheet.json]'); process.exit(2) }
export const argv = process.argv.slice(2), opt = { running: [] }
for (let i = 0; i < argv.length; i += 2) {
  const k = argv[i].slice(2), v = argv[i + 1]
  if (!argv[i].startsWith('--') || !FLAGS.includes(k) || v === undefined || v.startsWith('--')) usage()
  if (k === 'running') opt.running.push(v); else opt[k] = v
}
if (!opt.root) usage()
if (opt.copy !== undefined && (opt.mandate === undefined || opt.state !== undefined)) { console.error('now-facts.mjs: --copy takes --mandate and no --state'); process.exit(2) }
if (opt.slug !== undefined && !/^[a-z0-9-]+$/.test(opt.slug)) { console.error('now-facts.mjs: --slug takes [a-z0-9-] only'); process.exit(2) }
if (opt.mandate !== undefined && !/^[a-z0-9-]+$/.test(opt.mandate)) { console.error('now-facts.mjs: --mandate takes [a-z0-9-] only'); process.exit(2) }
// Who holds each proof (A10): the check, ship (passed in by name) or the merging program, for
// which a landing says `due`. Each class: the proofs it requires, in order, and the files it takes.
export const HOLDS = { paths: 'check', clean: 'check', gate: 'ship', footprint: 'ship', ci: 'merger' }
// The docs class is an allowlist (A7): a regular file added or modified under the top-level
// `docs/`, ending in `.md`, every segment ASCII `[A-Za-z0-9._-]` and none starting with `.`.
export const DOCS = /^docs\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.md$/
export const CLASSES = { docs: { proofs: ['gate', 'ci'], takes: (f) => /^[AM]$/.test(f.status) && f.mode === '100644' && f.tree === '100644' && DOCS.test(f.path) } }
export const passed = opt.proofs === undefined ? [] : opt.proofs.split(',')
if (opt.landing !== undefined && (!/^[a-z0-9-]+$/.test(opt.landing) || opt.state !== undefined || opt.mandate !== undefined)) { console.error('now-facts.mjs: --landing takes [a-z0-9-] only, and no --state or --mandate'); process.exit(2) }
if (opt.proofs !== undefined && (opt.landing === undefined || passed.some((p, i) => HOLDS[p] !== 'ship' || passed.indexOf(p) !== i))) { console.error('now-facts.mjs: --proofs takes --landing and the proofs ship holds, each once'); process.exit(2) }
export const cardSlug = opt.card ?? opt.answer
if (cardSlug !== undefined && (!/^[a-z0-9-]+$/.test(cardSlug) || (opt.card !== undefined && opt.answer !== undefined) || opt.state !== undefined || opt.mandate !== undefined || opt.landing !== undefined)) { console.error('now-facts.mjs: --card or --answer takes [a-z0-9-] only, alone, and no --state, --mandate or --landing'); process.exit(2) }
if ((opt.answer === undefined) !== (opt.id === undefined) || (opt.answer === undefined) !== (opt.asked === undefined) || (opt.asked !== undefined && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(opt.asked))) { console.error('now-facts.mjs: --answer takes --id and --asked, the id and the instant its --card line printed, and each takes --answer'); process.exit(2) }
export const root = resolve(opt.root)
if (opt.state !== undefined && resolve(opt.state) !== join(root, 'state.json')) { console.error('now-facts.mjs: --state takes <root>/state.json only'); process.exit(2) }
if (opt.sheet !== undefined && (resolve(opt.sheet) !== join(root, 'sheet.json') || opt.state !== undefined || opt.mandate !== undefined || opt.landing !== undefined || cardSlug !== undefined)) { console.error('now-facts.mjs: --sheet takes <root>/sheet.json only, and no --state, --mandate, --landing, --card or --answer'); process.exit(2) }
export const now = opt.now === undefined ? Date.now() : Date.parse(opt.now)
if (Number.isNaN(now)) { console.error('now-facts.mjs: --now takes an ISO date-time'); process.exit(2) }
export const repo = (git(root, ['rev-parse', '--show-toplevel']) || '').trim() || null
export const since = opt.since === undefined ? null : Date.parse(opt.since)
if (Number.isNaN(since)) { console.error('now-facts.mjs: --since takes an ISO date-time'); process.exit(2) }
// The root as the human types it in a command: relative to the repository top when inside it.
export const real = existsSync(root) ? realpathSync(root) : root
export const rel = repo && !relative(repo, real).startsWith('..') ? relative(repo, real) || '.' : root
// What a pause resumes, per the phase it stopped in.
export const RESUME = { mockups: () => '/gtm:design', spec: (s) => `/gtm:spec ${s}`, plan: (s, f) => f.spec && `/gtm:plan ${rel}/specs/${f.spec}`,
  delivery: (s, f) => f.plan && `/gtm:deliver ${rel}/plans/${f.plan}`, go: () => '/gtm:ship' }
for (const k of ['final review', 'correction']) RESUME[k] = RESUME.delivery

// Worktrees, the main checkout first: { path, name, branch }.
export const trees = (repo && git(repo, ['worktree', 'list', '--porcelain']) || '').split('\n\n').filter(Boolean).map((b) => {
  const path = (b.match(/^worktree (.+)$/m) || [])[1] || ''
  const ref = (b.match(/^branch refs\/heads\/(.+)$/m) || [])[1] || ''
  // What a removal would lose, ignored files included (a GTM root in a worktree); `?` if git fails.
  const st = path ? git(path, ['status', '--porcelain', '-z', '--ignored', '--untracked-files=normal']) : null
  const changes = st === null ? '?' : st.split('\0').filter((e) => /^.. /.test(e)).length
  return { path, name: safe(basename(path)), branch: ref ? safe(ref) : '?', changes }
})

// Backlog: stories with their epic, status and slug (from the Spec cell).
export const stories = []
export let section = null
for (const line of (read(join(root, 'backlog.md')) || '').split('\n')) {
  const h = line.match(/^## (.+?)(?: \(P\d\))?$/)
  if (h) { section = { name: label(h[1]), epic: false }; continue }
  const c = line.split('|').slice(1, -1).map((x) => x.trim())
  if (!section || c.length < 6 || c[0] === 'Story' || /^-+$/.test(c[0])) continue
  if (c[1] === 'epic') section.epic = true
  stories.push({ section, label: label(c[0]), type: c[1], status: c[3], slug: (c[5].match(/\d{4}-\d\d-\d\d-([a-z0-9-]+)\.md$/) || [])[1] })
}
export const active = stories.filter((s) => s.status === 'doing' && s.slug)
export const branchOf = (slug) => (trees.find((t) => t.branch.endsWith(`/${slug}`)) || {}).branch || '?'
export const slug = opt.slug ? safe(opt.slug) : (active.find((s) => branchOf(s.slug) === trees[0]?.branch) || active[0] || {}).slug || '?'

// Ledger: the last WINDOW measured run lines, struck lines out.
export const ledger = read(join(root, 'ledger.md')) || ''
export const runs = ledger.split('\n').filter((l) => /^- \d{4}-\d\d-\d\d · [^·]+ · run · .* · measured /.test(l)).slice(-WINDOW).map((l) => {
  const parts = {}, m = l.match(/ · measured [^:]+: ([^;]+)/)
  for (const p of (m ? m[1] : '').split(', ')) { const [k, v] = p.split(' '); parts[k] = /^\d+(\.\d+)?m$/.test(v) ? parseFloat(v) : null }
  const n = parseInt((l.match(/ · run · tasks (\d+)/) || [])[1], 10)
  if (parts.tasks != null) parts.task = n > 0 ? parts.tasks / n : null
  for (const k of ['final', 'fix']) if (!(k in parts)) parts[k] = 0
  return parts
})
export const med = (k) => { const xs = runs.map((r) => r[k]).filter((x) => x != null); return xs.length ? round(median(xs)) : null }

// A spec or plan is slug s's when its whole name is `<date>-<s>.md`, or with part `<date>-<s>-<part>.md`
// for a part a skill writes (gtm/SKILL.md, Milestone); any other suffix may be another story's.
export const PARTS = ['milestone']
export const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const named = (n, s, part) => new RegExp(`^\\d{4}-\\d\\d-\\d\\d-${esc(s)}${part ? `(-(${PARTS.join('|')}))?` : ''}\\.md$`).test(n)

export function facts(s) {
  const progressFile = join(root, 'reports', s, 'progress.md')
  const lines = (read(progressFile) || '').split('\n').filter((l) => l.startsWith('- '))
  const latest = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir), { withFileTypes: true }).filter((d) => d.isFile() && named(d.name, s)).map((d) => d.name).sort().pop() : undefined)
  const plan = latest('plans'), spec = latest('specs')
  const heads = plan ? (readFileSync(join(root, 'plans', plan), 'utf8').match(/^### Task \d+\b/gm) || []).map((h) => `t${+h.slice(9)}`) : []
  const of = plan ? heads.length || '?' : null
  const status = {}, events = []
  let phase = 'spec', unknown = false, paused = null, round = false
  // Two shapes orchestrators write, read strictly: `- task <n> · ` is task n's line, and
  // `- wave <ids> merged · ` (`T1-T4`, `T2,T3,T5`) a wave line; any near shape stays unknown.
  for (const l of lines.map((x) => x.replace(/^- task (\d+) · /, (_, n) => `- t${+n} · `).replace(/^- wave T\d+(?:[-,]T\d+)* merged · /, '- wave · '))) {
    const [step, second = ''] = l.slice(2).split(' · ')
    const word = (second.split(' (')[0] || '').trim()
    const done = /^(\d+ s|\?)$/.test(word)
    // `- paused · <phase>` starts a pause; any later line ends it. A PAUSED line moves no phase.
    if (step === 'paused') { paused = PHASES.slice(0, -1).includes(second.trim()) ? second.trim() : '?'; events.push('paused'); continue }
    paused = null
    // `- ci · <check> · <class> · <verdict> · <action> · …`: the check SAFE, the rest from CI's lists.
    // A CI round's own `fix` lines follow it and keep the phase at go.
    if (step === 'ci') {
      const [, check, cls, verdict, action] = l.slice(2).split(' · ')
      if (!SAFE.test(check || '') || !CI.class.includes(cls) || !CI.verdict.includes(verdict) || !CI.action.includes(action)) { unknown = true; continue }
      phase = 'go'; round = true; events.push(`ci: ${action}`); continue
    }
    if (step !== 'fix') round = false
    if (word === 'PAUSED') { if (/^t\d+$/.test(step)) status[step] = word }
    else if (step === 'design') phase = 'spec'
    else if (step === 'spec') phase = 'plan'
    else if (step === 'plan') phase = 'delivery'
    else if (/^t\d+$/.test(step)) { status[step] = word; phase = 'delivery' }
    else if (step === 'wave') phase = 'delivery'
    else if (step === 'final') phase = /ready$/.test(word) ? 'go' : 'correction'
    else if (step === 'fix') { if (!round) phase = 'final review' }
    else { unknown = true; continue }
    const name = { design: 'mockups', final: 'final review', fix: 'correction' }[step] || step
    events.push(`${name}: ${done ? 'done' : SAFE.test(word) || PHRASES.includes(word) ? word : '?'}`)
  }
  // Only the plan's own tasks count, by their heading numbers: a `t0`, a task the plan does not
  // have, or a gap in its numbering never moves the count.
  const doneTasks = Object.entries(status).filter(([t, w]) => /^(CLEAN|GATED)$/.test(w) && (typeof of !== 'number' || heads.includes(t))).length
  if (phase === 'delivery' && typeof of === 'number' && doneTasks >= of) phase = 'final review'
  if (new RegExp(`^- \\d{4}-\\d\\d-\\d\\d · ${esc(s)} · run · shipped`, 'm').test(ledger)) phase = 'shipped'
  const task = phase !== 'delivery' ? null : typeof of === 'number' ? { n: doneTasks + 1, of } : '?'
  const cmd = paused && RESUME[paused] ? RESUME[paused](s, { plan, spec }) : null
  const command = typeof cmd === 'string' && /^\/gtm:[a-z]+( [A-Za-z0-9._/-]+)?$/.test(cmd) ? cmd : '?'
  const handoff = existsSync(join(root, 'reports', s, 'handoff.md')) ? `reports/${s}/handoff.md` : '?'
  if (paused !== null) return { phase: unknown ? '?' : 'paused', resumes: unknown ? '?' : paused, resume: command, handoff, task: unknown || paused === '?' ? '?' : paused !== 'delivery' ? null : task, of, doneTasks, events, progressFile, plan, status }
  return { phase: unknown ? '?' : phase, task: unknown ? '?' : task, of, doneTasks, events, progressFile, plan, status }
}

export const mine = slug === '?' ? null : facts(slug)
export const story = stories.find((x) => x.slug === slug)
export const epic = story && story.section.epic ? story.section.name : null
export const nextStory = story ? (stories.filter((x) => x.section === story.section).find((x) => x.status === 'todo' && x.type !== 'epic') || {}).label || null : null
export const phase = mine ? mine.phase : '?'
export const next = { paused: 'resume', delivery: mine?.task?.n ? `task ${mine.task.n}` : '?', 'final review': 'final review', correction: 'correction', go: 'go', shipped: null, spec: 'spec', plan: 'plan', mockups: 'mockups' }[phase] ?? '?'

// ETA: remaining tasks (the running one in full) × the per-task median, plus each later phase.
export let eta
export const waitingKind = opt.waiting ? opt.waiting.split(',')[0] : null
if (!runs.length) eta = { none: 'no measured run yet', clock: null }
else {
  const left = PHASES.indexOf(phase === 'paused' ? mine.resumes : phase), parts = {}
  if (left >= 0 && left <= PHASES.indexOf('plan')) for (const k of ['spec', 'plan'].slice(Math.max(0, left - 1))) parts[k] = med(k)
  if (left >= 0 && left <= PHASES.indexOf('delivery')) parts.tasks = typeof mine.of === 'number' ? round((mine.of - mine.doneTasks) * med('task')) : null
  if (left >= 0 && left <= PHASES.indexOf('final review')) parts.final = med('final')
  if (left >= 0 && left <= PHASES.indexOf('correction')) parts.fix = med('fix')
  const vals = Object.values(parts)
  const minutes = left < 0 || vals.some((v) => v == null) ? '?' : round(vals.reduce((a, b) => a + b, 0))
  const at = new Date(now + (typeof minutes === 'number' ? minutes : 0) * 60000)
  const clock = waitingKind || phase === 'paused' || minutes === '?' ? null : `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  eta = { minutes, clock, runs: runs.length, perTask: med('task'), parts, afterAnswer: !!waitingKind }
}

// Running items, with liveness: past STOPPED × their phase median, the tree's last change.
export const lastChange = (tree) => {
  if (!tree) return null
  let t = parseInt(git(tree.path, ['log', '-1', '--format=%ct']) || '0', 10) * 1000
  const st = git(tree.path, ['status', '--porcelain', '-z', '--untracked-files=normal']) || ''
  for (const e of st.split('\0').filter(Boolean)) { const m = mtime(join(tree.path, e.slice(3))); if (m > t) t = m }
  return t ? Math.round((now - t) / 60000) : null
}
export const running = opt.running.map((r) => {
  const [kind, name, since, wt] = r.split(',')
  const at = Date.parse(since)
  if (!/^(task|final|fix|dispatch|workflow)$/.test(kind || '') || Number.isNaN(at)) return '?'
  const ageMin = Math.round((now - at) / 60000)
  const m = { task: med('task'), final: med('final'), fix: med('fix') }[kind]
  const tree = wt ? trees.find((t) => t.name === wt) : trees[0]
  return { kind, name: safe(name), since: new Date(at).toISOString(), ageMin, lastChangeMin: lastChange(tree), mayHaveStopped: m != null && ageMin > STOPPED * m }
})

// Staleness of the NOW.md on disk.
export const nowFile = join(root, 'NOW.md'), nowText = read(nowFile), stale = []
if (nowText === null) stale.push('missing')
else {
  const t = mtime(nowFile)
  for (const f of [mine?.progressFile, join(root, 'ledger.md'), join(root, 'backlog.md')]) if (f && mtime(f) > t) stale.push(`older than ${basename(f)}`)
  const crumb = (nowText.split('\n').find((l) => l.startsWith('>')) || '').slice(1).split(' › ').map((x) => x.trim())
  const b = crumb.find((x) => /^[a-z]+\/[a-z0-9-]+$/.test(x))
  if (b && !trees.some((x) => x.branch === b)) stale.push(`branch gone: ${safe(b)}`)
  for (const m of nowText.matchAll(/^- worktree (\S+)/gm)) if (!trees.some((x) => x.name === m[1])) stale.push(`worktree gone: ${safe(m[1])}`)
}

export const others = active.filter((x) => x.slug !== slug && (existsSync(join(root, 'reports', x.slug, 'progress.md')) || branchOf(x.slug) !== '?')).map((x) => {
  const f = facts(x.slug)
  return { slug: safe(x.slug), branch: branchOf(x.slug), phase: f.phase, task: f.task, updated: mtime(f.progressFile) ? new Date(mtime(f.progressFile)).toISOString() : null }
})

export const out = {
  updated: new Date(now).toISOString(), slug, branch: slug === '?' ? '?' : branchOf(slug), epic, phase, task: mine ? mine.task : '?',
  next, nextStory, eta, running, waiting: waitingKind ? { kind: safe(waitingKind), task: safe(opt.waiting.split(',')[1] || '') } : null,
  ...(phase === 'paused' ? { resumes: mine.resumes, resume: mine.resume, handoff: mine.handoff } : {}),
  worktrees: trees.slice(1).map(({ name, branch, changes }) => ({ name, branch, changes })), events: mine ? mine.events.slice(-EVENTS) : [], stale, others,
}
// With --since: this slug's specs and plans and this run's reports changed at or after that time,
// progress and handoff aside (a pause renames or lists them; a resume never reads them). A spec or
// plan is the slug's when `named` takes it, part allowed, and no longer backlog slug claims it;
// another story's files never reach the list. A spec or plan whose phase is over (the phase, or the
// one a pause resumes, comes after it) is approved and never listed; an unknown phase lists none.
export const stage = PHASES.indexOf(phase === 'paused' ? mine.resumes : phase)
export const open = { specs: stage >= 0 && stage <= PHASES.indexOf('spec'), plans: stage >= 0 && stage <= PHASES.indexOf('plan') }
export const longer = stories.filter((x) => x.slug && x.slug.startsWith(`${slug}-`))
export const ours = (n) => named(n, slug, true) && !longer.some((x) => named(n, x.slug, true))
if (since !== null) {
  const dirs = slug === '?' ? [] : ['specs', 'plans', `reports/${slug}`]
  out.changed = dirs.flatMap((d) => (existsSync(join(root, d)) ? readdirSync(join(root, d), { withFileTypes: true }).filter((e) => e.isFile() && (d.startsWith('reports/') || (open[d] && ours(e.name)))).map((e) => `${d}/${e.name}`) : []))
    .filter((f) => !/\/(progress|handoff)\.md$/.test(f) && mtime(join(root, f)) >= since).map(safe).sort()
}
if (out.waiting && out.waiting.task === '?' && !opt.waiting.includes(',')) out.waiting.task = null
export const hasUnknown = (v) => v === '?' || (typeof v === 'string' && v.endsWith(': ?')) || (v && typeof v === 'object' && Object.values(v).some(hasUnknown))

// The state: the facts above for a program, every `?` a `null`, plus what the run view leaves to
// the page: the plan's steps, the open card, the branch's place in a milestone and its story.
export const nul = (v) => (v === '?' ? null : Array.isArray(v) ? v.map(nul) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, nul(x)])) : v)
export const text = (s, n) => (typeof s === 'string' && label(s, n)) || null
// A regular file of at most 1 MiB, or null: a link, a folder or a FIFO is never read.
export const bytes = (f) => { try { const st = lstatSync(f); return st.isFile() && st.size <= 1 << 20 ? readFileSync(f) : null } catch { return null } }
export const small = (f) => { const b = bytes(f); return b === null ? null : b.toString('utf8') }
export const sha = (buf) => createHash('sha256').update(buf).digest('hex')
// The run's date, YYYY-MM-DD in local time.
export const today = () => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
// What a path is, not followed: 'file', 'dir', 'other' (a link, a FIFO) or null when absent.
export const kind = (f) => { try { const st = lstatSync(f); return st.isFile() ? 'file' : st.isDirectory() ? 'dir' : 'other' } catch { return null } }
// The record --copy appends: the sha256 of the mandate file's raw bytes, the slug's last one wins.
export const RECORD = /^- \d{4}-\d\d-\d\d · ([a-z0-9-]+) · ruling · mandate: sha256 ([0-9a-f]{64})$/
export const recorded = (s, t) => { let h = null; for (const l of t.split('\n')) { const m = l.match(RECORD); if (m && m[1] === s) h = m[2] } return h }
// Text t with the lines of its fenced code blocks blanked, so an example is never read as the
// thing; a fence closes on a run of its character at least as long, alone on its line.
export function unfenced(t) {
  if (t === null) return null
  let open = null
  return t.split('\n').map((l) => {
    const f = l.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (open) { if (f && f[1][0] === open[0] && f[1].length >= open.length && !f[2].trim()) open = null; return '' }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) { open = f[1]; return '' }
    return l
  }).join('\n')
}
// What git answers, with its exit code and its message in the C locale; never throws.
const ask = (cwd, args) => {
  try {
    return { code: 0, out: execFileSync('git', ['--no-optional-locks', '--no-replace-objects', '-c', 'core.commitGraph=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_GRAFT_FILE: '/dev/null', LC_ALL: 'C', LANGUAGE: '' } }), err: '' }
  } catch (e) { return { code: typeof e.status === 'number' ? e.status : -1, out: null, err: String(e.stderr || ''), enoent: e.code === 'ENOENT' } }
}
// No repository at all: git says so (up to the root, or to a mount point), and no folder from dir
// up holds a `.git` entry, so a damaged `.git` (an empty HEAD, an unreadable folder) never reads
// as none. Any other failure is a git that cannot answer; git missing from PATH says so.
const NOREPO = /^fatal: not a git repository \(or any (?:of the parent directories|parent up to mount point )/m
// The walk follows the real path, as git's own search does, so a link neither hides a `.git` nor
// adds one; it returns the folder holding the `.git` entry, or null.
const realDir = (dir) => { try { return realpathSync(dir) } catch { return resolve(dir) } }
const dotGit = (dir) => { for (let d = realDir(dir); ; d = dirname(d)) { try { lstatSync(join(d, '.git')); return d } catch {} if (dirname(d) === d) return null } }
const none = (dir, r) => NOREPO.test(r.err) && dotGit(dir) === null
// Why git did not answer in dir: missing from PATH only when the spawn found no git in a real
// folder; a `.git` it does not see is named, so the user can repair or remove it.
const failed = (dir, r) => {
  if (r.code === -1 && r.enoent) { try { if (statSync(dir).isDirectory()) return 'git not found' } catch {} return 'git could not be read: no such folder' }
  const at = NOREPO.test(r.err) && dotGit(dir)
  return at ? `git could not be read: a .git git does not read at ${at}` : 'git could not be read'
}
// Why this run may not write in root, or null: the root or the current folder in a linked
// worktree, or a git that cannot answer there (a broken worktree, a refused safe.directory). It
// fails closed: an unreadable git is never read as "not linked".
export const linkedWhy = () => {
  for (const dir of [root, process.cwd()]) {
    const d = ask(dir, ['rev-parse', '--path-format=absolute', '--git-dir']), c = ask(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
    if (d.code === 0 && c.code === 0) { if (d.out !== c.out) return 'a linked worktree'; continue }
    if (!none(dir, d) || !none(dir, c)) return failed(dir, d.code === 0 ? c : d)
  }
  return null
}
// Why a root file may not be written, or null: git tracks it, or git cannot say (fails closed).
export const trackedWhy = (rel) => {
  const t = ask(root, ['ls-files', '--error-unmatch', '--', rel])
  return t.code === 0 ? 'tracked by git' : t.code === 1 || none(root, t) ? null : failed(root, t)
}
