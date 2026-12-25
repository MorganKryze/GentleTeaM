#!/usr/bin/env node
// The usage step chained to the status line, its install into the user settings, and its reader.
//   (stdin)  status-line JSON in: writes <config>/gtm/usage.json atomically (v, time, and each
//            window's used_percentage and resets_at, nothing else), prints `5h <p>% · 7d <q>%`,
//            a window the status line leaves out left out here too, never as 0% or `?`.
//            --breadcrumb also prints, first, the run's progress line from <root>/state.json v 1 in
//            the config's language.human (slug, tasks done, milestone, what waits, ~HH:MM), or
//            without a readable v 1 state of NOW.md's slug and no older than NOW.md, NOW.md's
//            first `>` line as before;
//            --quiet drops the usage line.
//            Always exits 0: a status line must never break.
//   --install <settings.json> [--breadcrumb]   copy this file to <config>/gtm/ and chain it before
//            the old statusLine command, kept byte for byte in a `{ }` group that gets the whole
//            stdin; a rerun changes nothing. An old command ending in `\` or holding `<<` is
//            refused (exit 1, nothing written).
//   --uninstall <settings.json>                put the old command back (or remove the step alone).
//   --read [--ledger <file>] [--tokens <k left>] [--minutes <left>] [--now <ISO>]   per window:
//            used %, reset, minutes to it, age, flag. No reading: `none`; past 30 min: `stale`.
// A missing settings path or a bad --now is a usage error (exit 2).
// <config> = ${CLAUDE_CONFIG_DIR:-$HOME/.claude}. No network, no git. No dependencies.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, copyFileSync, realpathSync, statSync, lstatSync, chmodSync, openSync, readSync, closeSync } from 'node:fs'

// The first 64 KiB of a plain file, or '' (a FIFO, device or missing file is never read).
const head = (f) => {
  try {
    if (!statSync(f).isFile()) return ''
    const fd = openSync(f, 'r'), b = Buffer.alloc(1 << 16), n = readSync(fd, b, 0, b.length, 0)
    closeSync(fd); return b.toString('utf8', 0, n)
  } catch { return '' }
}
import { join, dirname, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const WINDOWS = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }
const THRESHOLD = { five_hour: 80, seven_day: 90, spend_limit: 90 }
const STALE_MIN = 30, RUNS = 5, MIN_RUNS = 2, CRUMB = 100
const LINE = 80, CELLS = 10
const WORDS = {
  en: { go: 'waits for your go', answer: 'waits for your answer', paused: 'paused', mockups: 'mockups', spec: 'spec', plan: 'plan', 'final review': 'final review', correction: 'correction' },
  fr: { go: 'attend ton go', answer: 'attend ta réponse', paused: 'en pause', mockups: 'maquettes', spec: 'spec', plan: 'plan', 'final review': 'revue finale', correction: 'correction' },
}
const PHASES = ['paused', 'go', 'mockups', 'spec', 'plan', 'final review', 'correction']
const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const store = join(config, 'gtm', 'usage.json'), step = join(config, 'gtm', 'usage-line.mjs')
const argv = process.argv.slice(2), flag = (k) => argv.includes(k), val = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined)
const atomic = (file, text, mode) => { mkdirSync(dirname(file), { recursive: true }); const t = `${file}.${process.pid}.tmp`; writeFileSync(t, text, { mode: mode ?? 0o666 }); if (mode !== undefined) chmodSync(t, mode); renameSync(t, file) }
const iso = (r) => { const d = new Date(typeof r === 'number' ? r * 1000 : typeof r === 'string' ? Date.parse(r) : NaN); return Number.isFinite(d.getTime()) ? d.toISOString() : null }
const clean = (s) => [...s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()].slice(0, CRUMB).join('')
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const round = (x) => Math.round(x * 10) / 10
const quote = (p) => (/["$`\\\n]/.test(p) ? null : `"${p}"`)
const usage = (msg) => { console.error(`usage-line: ${msg}`); process.exit(2) }
const path = (k) => { const p = val(k); if (!p || p.startsWith('--')) usage(`${k} needs a settings file path`); return p }

// The GTM root of a project folder, absolute: a `GTM root:` line of CLAUDE.local.md, then CLAUDE.md.
const rootOf = (dir) => {
  let root = '.gtm'
  for (const f of ['CLAUDE.local.md', 'CLAUDE.md']) {
    const m = head(join(dir, f)).match(/^GTM root: *(\S+)\s*$/m)
    if (m) { root = m[1]; break }
  }
  return resolve(dir, root)
}
// The run state when it is a v 1 object, else null (missing, refused, not JSON, another version),
// and null when it is older than NOW.md, or NOW.md's line 1, `# <slug> · `, names another slug:
// the state is written right after NOW.md, so either means its write failed or was skipped.
const age = (f) => { try { return statSync(f).mtimeMs } catch { return -Infinity } }
const state = (root) => {
  try {
    const f = join(root, 'state.json'), s = JSON.parse(head(f)), now = head(join(root, 'NOW.md')).match(/^# (\S+) · /)?.[1]
    return s !== null && typeof s === 'object' && !Array.isArray(s) && s.v === 1 && (now === undefined || now === s.slug) && age(f) >= age(join(root, 'NOW.md')) ? s : null
  } catch { return null }
}
// NOW.md's first `>` line, cleaned; none once the branch has shipped.
const nowLine = (root) => {
  const line = head(join(root, 'NOW.md')).split('\n').find((l) => l.startsWith('>'))
  return line && !/ › shipped\b/.test(line) ? clean(line.slice(1)) : null
}
// `<slug>[ <bar> <done>/<total>][ · M <n>/<of>][ · <what>][ · ~<HH:MM>]`, at most LINE characters.
// Only the cleaned slug comes from the state's text; every other field is type-checked and the
// words come from WORDS, in `language.human` under a top-level `language:` block, else English.
function progress(s, root) {
  const slug = typeof s.slug === 'string' ? clean(s.slug) : ''
  if (s.phase === 'shipped' || !slug) return null
  const code = head(join(root, 'config.yml')).match(/^language:.*\n(?:[ \t].*\n)*?[ \t]+human: *["']?([A-Za-z]{2})(?:-[A-Za-z0-9]+)?(?=[ #"']|$)/m)?.[1].toLowerCase()
  const w = Object.hasOwn(WORDS, code ?? '') ? WORDS[code] : WORDS.en
  let line = slug
  const steps = Array.isArray(s.steps) ? s.steps : [], done = steps.filter((x) => x?.status === 'done').length
  if (steps.length) {
    const bar = steps.length > CELLS ? '▰'.repeat(Math.floor((done * CELLS) / steps.length)).padEnd(CELLS, '▱') : steps.map((x) => (x?.status === 'done' ? '▰' : '▱')).join('')
    line += ` ${bar} ${done}/${steps.length}`
  }
  const m = s.milestone
  if (Number.isSafeInteger(m?.n) && Number.isSafeInteger(m?.of) && m.n >= 1 && m.n <= m.of) line += ` · M ${m.n}/${m.of}`
  const wait = s.waiting, phase = s.phase
  const what = wait !== null && typeof wait === 'object' && !Array.isArray(wait) ? (wait.kind === 'go' ? w.go : w.answer)
    : PHASES.includes(phase) ? w[phase] : null
  if (what) line += ` · ${what}`
  const clock = s.eta?.clock
  if (typeof clock === 'string' && /^\d\d:\d\d$/.test(clock)) line += ` · ~${clock}`
  return [...line].slice(0, LINE).join('')
}

function stepMode() {
  let input = {}
  try { input = JSON.parse(readFileSync(0, 'utf8')) } catch { return }
  const out = []
  if (flag('--breadcrumb')) {
    const dir = input?.workspace?.project_dir || input?.cwd
    if (typeof dir === 'string') {
      let l = null
      try { const root = rootOf(dir), s = state(root); l = s ? progress(s, root) : nowLine(root) } catch {}
      if (l) out.push(l)
    }
  }
  const limits = {}, rl = input?.rate_limits || {}
  for (const k of Object.keys(WINDOWS)) {
    const w = rl[k], p = w?.used_percentage
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || (k !== 'spend_limit' && p > 100)) continue
    limits[k] = { used_percentage: p, resets_at: iso(w.resets_at) }
  }
  if (Object.keys(limits).length) {
    atomic(store, JSON.stringify({ v: 1, at: new Date().toISOString(), ...limits }) + '\n')
    const line = Object.entries(limits).filter(([k]) => k !== 'spend_limit').map(([k, w]) => `${WINDOWS[k]} ${Math.round(w.used_percentage)}%`).join(' · ')
    if (line && !flag('--quiet')) out.push(line)
  }
  if (out.length) console.log(out.join('\n'))
}

function settings(file, edit) {
  let link = false
  try { link = lstatSync(file).isSymbolicLink() } catch {}
  if (link && !existsSync(file)) { console.error(`usage-line: ${file} links to a missing file; nothing written`); process.exit(1) }
  let s
  try { s = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {} } catch { console.error(`usage-line: ${file} does not parse; nothing written`); process.exit(1) }
  if (s === null || typeof s !== 'object' || Array.isArray(s)) { console.error('usage-line: settings are not an object; nothing written'); process.exit(1) }
  const next = edit(s)
  if (next === undefined) return
  // Write through a symlink to its target and keep the old mode (0600 for a new file): the
  // settings can hold secrets, and a dotfiles link must stay a link.
  const real = existsSync(file) ? realpathSync(file) : file
  atomic(real, JSON.stringify(next, null, 2) + '\n', existsSync(real) ? statSync(real).mode & 0o7777 : 0o600)
}
function install(file) {
  const q = quote(step)
  const qf = quote(file)
  if (!q || !qf) { console.error('usage-line: the config folder or settings path holds a quote, $, ` or \\; nothing written'); process.exit(1) }
  const crumb = flag('--breadcrumb')
  const alone = `node ${q}${crumb ? ' --breadcrumb' : ''}`
  const prefix = crumb ? `i=$(cat); printf '%s' "$i" | node ${q} --breadcrumb --quiet 2>/dev/null; printf '%s' "$i" | {\n`
    : `i=$(cat); printf '%s' "$i" | node ${q} >/dev/null 2>&1; printf '%s' "$i" | {\n`
  settings(file, (s) => {
    const sl = s.statusLine
    if (sl !== undefined && (sl === null || typeof sl !== 'object' || sl.type !== 'command' || typeof sl.command !== 'string')) { console.error('usage-line: statusLine is not a command; nothing written'); process.exit(1) }
    const old = sl ? strip(sl.command) : null
    // A trailing `\` would join the closing `}` to the old command; a heredoc can swallow it.
    if (old && (/\\\s*$/.test(old) || old.includes('<<'))) { console.error('usage-line: the old status line ends in a backslash or holds a heredoc, which the { } group cannot hold; nothing written'); process.exit(1) }
    mkdirSync(dirname(step), { recursive: true })
    const self = fileURLToPath(import.meta.url)
    if (self !== step) { copyFileSync(self, `${step}.tmp`); renameSync(`${step}.tmp`, step) }
    const command = old === null || old === '' ? alone : `${prefix}${old}\n}`
    if (sl && sl.command === command) return undefined
    return { ...s, statusLine: { ...(sl || {}), type: 'command', command } }
  })
  console.log(`undo: node ${q} --uninstall ${qf}`)
}
// The old command under any form of the prefix this script writes; '' for the step alone.
function strip(cmd) {
  const m = cmd.match(/^i=\$\(cat\); printf '%s' "\$i" \| node "[^"]*usage-line\.mjs"(?: --breadcrumb --quiet 2>\/dev\/null| >\/dev\/null 2>&1); printf '%s' "\$i" \| \{\n([\s\S]*)\n\}$/)
  if (m) return m[1]
  return /^node "[^"]*usage-line\.mjs"( --breadcrumb)?$/.test(cmd) ? '' : cmd
}
function uninstall(file) {
  settings(file, (s) => {
    const sl = s.statusLine
    if (!sl || typeof sl.command !== 'string') return undefined
    const old = strip(sl.command)
    if (old === sl.command) return undefined
    const next = { ...s }
    if (old === '') delete next.statusLine; else next.statusLine = { ...sl, command: old }
    return next
  })
}

function read() {
  const now = flag('--now') ? Date.parse(val('--now')) : Date.now()
  if (!Number.isFinite(now)) usage('--now needs an ISO date')
  if (!existsSync(store)) { console.log('none'); return 0 }
  let u
  try { u = JSON.parse(readFileSync(store, 'utf8')) } catch { console.log('?'); return 1 }
  if (!u || u.v !== 1 || !Number.isFinite(Date.parse(u.at))) { console.log('?'); return 1 }
  const age = Math.round((now - Date.parse(u.at)) / 60000)
  const tokens = Number(val('--tokens')), minutes = Number(val('--minutes'))
  const rates = {}
  if (val('--ledger') && existsSync(val('--ledger'))) {
    const lines = readFileSync(val('--ledger'), 'utf8').split('\n').filter((l) => /^- \d{4}-\d\d-\d\d · [^·]+ · run · .* · measured [\d.]+m (\d+)k .* · limits /.test(l)).slice(-RUNS)
    for (const [k, tag] of [['five_hour', '5h'], ['seven_day', '7d']]) {
      const xs = lines.map((l) => { const t = +l.match(/ · measured [\d.]+m (\d+)k/)[1], d = l.match(new RegExp(` · limits .*\\b${tag} \\+(\\d+(?:\\.\\d+)?)%`)); return d && t > 0 ? +d[1] / (t / 100) : null }).filter((x) => x != null)
      if (xs.length >= MIN_RUNS) rates[k] = median(xs)
    }
  }
  const out = []
  for (const k of Object.keys(WINDOWS)) {
    const w = u[k]
    if (!w) continue
    const reset = Date.parse(w.resets_at), toReset = Number.isFinite(reset) ? Math.max(0, Math.round((reset - now) / 60000)) : null
    const used = Number.isFinite(reset) && reset <= now ? 0 : w.used_percentage
    let flagged, projected = null
    if (rates[k] != null && Number.isFinite(tokens) && Number.isFinite(minutes) && minutes > 0) {
      projected = round(used + rates[k] * (tokens / 100) * Math.min(1, (toReset ?? minutes) / minutes))
      flagged = projected >= 100
    } else flagged = used >= THRESHOLD[k]
    out.push(`${WINDOWS[k]} ${round(used)}% · resets ${Number.isFinite(reset) ? new Date(reset).toISOString() : '?'} · in ${toReset ?? '?'} min${projected != null ? ` · projected ${projected}%` : ''}${flagged ? ' · flag' : ''}`)
  }
  out.push(age > STALE_MIN ? `stale · read ${age} min ago` : `read ${age} min ago`)
  console.log(out.join('\n'))
  return 0
}

if (flag('--install')) install(path('--install'))
else if (flag('--uninstall')) uninstall(path('--uninstall'))
else if (flag('--read')) process.exit(read())
else { try { stepMode() } catch {} process.exit(0) }
