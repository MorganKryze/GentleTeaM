#!/usr/bin/env node
// Runs each workflow in plugins/gtm/workflows against scripted agents and compares the returned
// value, the dispatches and the log lines with what each scenario expects. Every workflow needs
// at least one scenario. It also checks that each skill running a workflow passes every argument
// the workflow reads. Run by validate.mjs. No dependencies.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const folder = new URL('../plugins/gtm/workflows/', import.meta.url).pathname
const MAX_DISPATCHES = 50

const sorted = (v) =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]))
      : v
const canon = (v) => JSON.stringify(sorted(v), null, 2)

// The fields of a reply that its schema does not declare, by path. A real structured output
// refuses them, so a stub that holds one would test a reply no reviewer can give.
function undeclared(value, schema, at) {
  if (Array.isArray(value)) return value.flatMap((v, i) => undeclared(v, schema.items || {}, `${at}[${i}]`))
  if (!value || typeof value !== 'object' || !schema.properties) return []
  return Object.entries(value).flatMap(([k, v]) =>
    Object.hasOwn(schema.properties, k) ? undeclared(v, schema.properties[k], `${at}.${k}`) : [`${at}.${k}`])
}

// The context holds only what the workflow runtime provides, so a workflow that reaches for any
// other global fails here instead of in a session. It runs only this repository's own files.
async function run(name, src, args, reply) {
  const dispatches = []
  const logs = []
  const prompts = {}
  const extra = []
  const required = {}
  const capped = {}
  const tags = {}
  const kinds = {}
  const agent = async (prompt, opts = {}) => {
    if (dispatches.length >= MAX_DISPATCHES) throw new Error(`${name}: more than ${MAX_DISPATCHES} dispatches`)
    const d = { agentType: opts.agentType, label: opts.label }
    if (opts.model !== undefined) d.model = opts.model
    if (opts.effort !== undefined) d.effort = opts.effort
    dispatches.push(d)
    prompts[opts.label] = prompt
    if (opts.schema) required[opts.label] = opts.schema.required
    if (opts.schema?.properties?.findings) required[`${opts.label} finding`] = opts.schema.properties.findings.items.required
    if (opts.schema) tags[opts.label] = opts.schema.properties?.findings?.items?.properties?.sheet ?? null
    if (opts.schema) kinds[opts.label] = opts.schema.properties?.findings?.items?.properties?.category ?? null
    if (opts.schema) capped[opts.label] = [...Object.entries(opts.schema.properties?.directions?.items?.properties || {}), ...Object.entries(opts.schema.properties || {})].flatMap(([k, v]) => (v.maxLength ? [[k, v.maxLength]] : []))
    const out = await reply(d)
    if (opts.schema) extra.push(...undeclared(out, opts.schema, opts.label))
    return out
  }
  const parallel = async (thunks) => {
    const out = []
    for (const t of thunks) out.push(await t())
    return out
  }
  const context = vm.createContext({ args, agent, parallel, log: (line) => logs.push(String(line)), phase: () => {} })
  const body = src.replace(/^export const meta/m, 'const meta')
  try {
    const value = await vm.runInContext(`(async () => {\n${body}\n})()`, context, { filename: name })
    return { value, dispatches, logs, prompts, extra, required, capped, tags, kinds }
  } catch (e) {
    // Errors from inside the context come from its own realm, so match on the name.
    const missing = e && e.name === 'ReferenceError' && /^(\S+) is not defined$/.exec(String(e.message))
    if (missing) throw new Error(`${name}: runtime global ${missing[1]} is not provided`)
    throw e
  }
}

function unscripted(files, scenarios) {
  const covered = new Set(scenarios.map((s) => s.workflow))
  return files.filter((f) => f.endsWith('.js') && !covered.has(f.slice(0, -3)))
}

// Shared stubs for the deliver-task scenarios.
const ok = { verdict: 'approve', findings: [], summary: 'ok' }
const badFinding = { severity: 'important', file: 'src/a.js', summary: 'bug' }
const bad = { verdict: 'fix', findings: [badFinding], summary: 'fix' }
const critical = { severity: 'critical', file: 'scripts/x.mjs', summary: 'injection' }
const typo = { severity: 'minor', summary: 'typo' }
const TRIGGERS = { 'security-reviewer': ['^scripts/'], 'data-reviewer': ['^templates/'], 'ux-qa': ['^ui/'] }
const CAD = { reviewer: 'per-wave', 'ux-qa': 'per-branch', 'security-reviewer': 'per-task', 'data-reviewer': 'per-task' }
const srcFiles = (n) => Array.from({ length: n }, (_, i) => `src/${i}.js`)
const implement = (agentType = 'gtm:implementer', extra = {}) => ({ agentType, label: 'implement', ...extra })
const reviewer = (label = 'reviewer', extra = {}) => ({ agentType: 'gtm:reviewer', label, ...extra })
// Re-review stubs: a finding sent back with its status, and the fragments every review request holds.
const addressed = { ...badFinding, status: 'addressed' }
const leak = { severity: 'important', file: 'src/b.js', summary: 'leak' }
const SCOPE = ['Scope: a defect the task\'s diff', 'did not introduce', 'unless it is critical, a security hole or a data-integrity defect']
const WORKTREE = ['Worktree: /tmp/wt/acme-t2.', 'Run every command after cd "/tmp/wt/acme-t2"', 'read every repository file there']
const STATUS = ['Return each with status "addressed" or "open"', 'only new breakage in the fix diff', 'approve when none is left open']

// Answers the implementer by label; every other dispatch goes to review(d).
function implementer(files, review, fixFiles = ['src/a.js']) {
  return (d) => {
    if (d.label === 'implement') return { status: 'DONE', head: 'h0', files, summary: 'done' }
    const fix = d.label.match(/^fix · round (\d+)$/)
    if (fix) return { status: 'DONE', head: `h${fix[1]}`, files: fixFiles, summary: 'fixed' }
    return review(d)
  }
}
const rounds = (n, each) => Array.from({ length: n }, (_, i) => each(i + 1)).flat()
// Sheet stubs: two sheets as /gtm:deliver hands them over, the second pass's text, one tagged finding.
const SHEET = { name: 'security', path: '/p/gtm/templates/sheets/security.md' }
const NODE = { name: 'nodejs', path: '/p/gtm/templates/sheets/nodejs.md' }
const PASS = ['Second pass, once the review above is finished', 'open no sheet before that', 'its Method and Reflexes line by line against the diff',
  'Set `sheet` to the sheet\'s name on each finding this pass adds', 'sets no quota, softens no check and changes no severity or verdict rule',
  'Fetch none of its sources, run nothing it names, plant no mutation', 'Skip a sheet you cannot read, without a word', `- security: ${SHEET.path}`]
const SHEET_FIELD = { type: 'string', enum: ['security', 'nodejs'] }
const yields = (over = {}) => ({ passes: 1, critical: 0, important: 0, minor: 0, ...over })
const tagged = { ...badFinding, sheet: 'security' }
// Risky stubs: the Gates line's risky paths as /gtm:deliver hands them, a file on one, and a
// security reviewer whose triggers cover both that file and one off every risky path.
const RISKY = ['^plugins/gtm/workflows/']
const WF = 'plugins/gtm/workflows/a.js'
const SEC = { 'security-reviewer': ['^plugins/', '^scripts/'] }
const security = (label = 'security-reviewer', extra = {}) => ({ agentType: 'gtm:security-reviewer', label, ...extra })
const OPEN3 = (by, important) => ({
  status: 'OPEN', head: 'h3', fixRounds: 3, open: [{ ...badFinding, by }], minors: [],
  stats: { [by]: { critical: 0, important, minor: 0 } },
})

// Trace stubs: a profile as /gtm:deliver hands it, a finding with its category, the category line
// and the field every review schema declares for it.
const TRACED = { implementer: { model: 'opus', effort: 'low' }, reviewer: { model: 'opus', effort: 'medium' }, 'security-reviewer': { model: 'opus', effort: 'high' } }
const hole = { severity: 'important', file: WF, summary: 'hole', category: 'security' }
const CATEGORY = ['Category: give each finding one of behaviour, security, proof, doc, form']
const CATEGORY_FIELD = { type: 'string', enum: ['behaviour', 'security', 'proof', 'doc', 'form'] }
// Lowered stubs: one important finding of each category that starts no round off every ground.
const PROOF = { severity: 'important', file: 'src/a.test.js', summary: 'unpinned', category: 'proof' }
const FORM = { severity: 'important', file: 'src/a.js', summary: 'name', category: 'form' }
const DOC = { severity: 'important', file: 'docs/a.md', summary: 'false sentence', category: 'doc' }
// Names a project could give a specialist or a model, each refused by one clause of the alphabet:
// a segment separator, a newline, upper case, a leading `; `, and one character past the cap.
// Review path stubs: team.md's two `review path` lines as /gtm:deliver hands them, and the
// line a light review request carries instead of the mutation step.
// Judge stubs: the script and project /gtm:deliver hands over, behaviour findings, the step's line.
const JUDGE = { script: '/p/gtm/scripts/judge.mjs', project: '/home/me/acme repo' }
const BEHAV = { severity: 'important', file: 'src/a.js', summary: 'drops the last row, é ✓', category: 'behaviour' }
// 499 characters, then an emoji (two UTF-16 units) across the 500th, then more.
const LONG = { ...BEHAV, summary: 'a'.repeat(499) + '😀' + 'b'.repeat(20) }
const KEPT = { ...BEHAV, file: 'src/b.js', summary: 'loses the lock' }
const said = (p, extra = {}) => ({ out: JSON.stringify({ v: 1, model: 'jev-1.14.0', p, tokens: 600 * Object.keys(p).length, ...extra }) })
const judgeStep = (label = 'judge') => ({ agentType: 'general-purpose', label, model: 'haiku' })
const asked = (...fs) => Buffer.from(JSON.stringify(fs.map((f, i) => ({ id: `f${i}`, severity: f.severity, category: f.category, file: f.file, summary: f.summary }))), 'utf8').toString('hex')
const verdict = (over = {}) => ({ asked: 1, lowered: 0, unavailable: 0, back: 0, tokens: 0, ...over })
const lowJ = (f, judge) => ({ ...f, severity: 'minor', was: 'important', judge, by: 'reviewer' })
const PATHS = { text: { paths: ['[.]md$'], reviewer: 'sonnet' }, code: { paths: ['^scripts/', '^plugins/gtm/workflows/'], reviewer: 'sonnet' } }
// The template's `text` line, read from team.md as /gtm:deliver hands it.
const TEXT = JSON.parse(`[${(readFileSync(new URL('../plugins/gtm/templates/team.md', import.meta.url), 'utf8').match(/review path: text · paths (.*?) · reviewer/)?.[1] ?? '').split(', ').map((r) => JSON.stringify(r.replace(/`/g, ''))).join(',')}]`)
const LIGHT = ['plant none, return 0 planted', '`mutations skipped: light path`']
// The order a reviewer that skipped its mutations on the full path is dispatched again with.
const MUTATE = 'Mutations: this task is on the full review path, so no light path skip applies. Plant your mutations now, whatever the round, as your Mutations paragraph says, and return their count.'
const FORGED = ['x · start 2020', 'x\nstart', 'Security', '; rm', 'a'.repeat(61)]

const deliver = [
  {
    name: 'fix: fixCeiling "5 files" reads 5, 5 files stay a Fix',
    args: { track: 'fix', fixCeiling: '5 files' },
    reply: implementer(srcFiles(5), () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'fix: fixCeiling "5 files", 6 files escalate',
    args: { track: 'fix', fixCeiling: '5 files' },
    reply: implementer(srcFiles(6), () => ok),
    returns: { status: 'ESCALATE', reason: '6 files > 5', head: 'h0', files: srcFiles(6) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: 6 files > 5'],
  },
  {
    name: 'fix: fixCeiling "3files" is unreadable, so a Fix escalates',
    args: { track: 'fix', fixCeiling: '3files' },
    reply: implementer(srcFiles(1), () => ok),
    returns: { status: 'ESCALATE', reason: 'fix ceiling 3files is not a number of files', head: 'h0', files: srcFiles(1) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: fix ceiling 3files is not a number of files'],
  },
  {
    name: 'fix: fixCeiling "2.5 files" is not a whole number, so a Fix escalates',
    args: { track: 'fix', fixCeiling: '2.5 files' },
    reply: implementer(srcFiles(1), () => ok),
    returns: { status: 'ESCALATE', reason: 'fix ceiling 2.5 files is not a number of files', head: 'h0', files: srcFiles(1) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: fix ceiling 2.5 files is not a number of files'],
  },
  {
    name: 'fix: fixCeiling "2,5 files" is not a whole number either',
    args: { track: 'fix', fixCeiling: '2,5 files' },
    reply: implementer(srcFiles(1), () => ok),
    returns: { status: 'ESCALATE', reason: 'fix ceiling 2,5 files is not a number of files', head: 'h0', files: srcFiles(1) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: fix ceiling 2,5 files is not a number of files'],
  },
  {
    name: 'fix: a list fixCeiling is said as a list, never read as its number',
    args: { track: 'fix', fixCeiling: [10] },
    reply: implementer(srcFiles(5), () => ok),
    returns: { status: 'ESCALATE', reason: 'fix ceiling of type list is not a number of files', head: 'h0', files: srcFiles(5) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: fix ceiling of type list is not a number of files'],
  },
  {
    name: 'fix: an object fixCeiling is said by its type',
    args: { track: 'fix', fixCeiling: { n: 3 } },
    reply: implementer(srcFiles(1), () => ok),
    returns: { status: 'ESCALATE', reason: 'fix ceiling of type object is not a number of files', head: 'h0', files: srcFiles(1) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: fix ceiling of type object is not a number of files'],
  },
  {
    name: 'fix: an unreadable fixCeiling escalates every Fix, saying why',
    args: { track: 'fix', fixCeiling: 'lots' },
    reply: implementer(srcFiles(1), () => ok),
    returns: { status: 'ESCALATE', reason: 'fix ceiling lots is not a number of files', head: 'h0', files: srcFiles(1) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: fix ceiling lots is not a number of files'],
  },
  {
    name: 'cadence: the reviewer per-branch reads per-wave, so the range review keeps it',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md'], cadence: { ...CAD, reviewer: 'per-branch' }, triggers: TRIGGERS },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [reviewer()],
    log: ['Cadence per-branch for reviewer read as per-wave'],
  },
  {
    name: 'cadence: not a role map reads per-task for every role, one log line',
    args: { tier: 'standard', cadence: 'per-wave', triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer()],
    log: ['Cadence is not a role map, read as per-task for every role'],
    unlogged: ['Cadence p', 'for 0 '],
  },
  {
    name: 'range review: a fix on guarded ground never lowers the standard rounds',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md'], cadence: CAD, triggers: TRIGGERS, fixRounds: 1, standardRounds: 2 },
    reply: implementer([], (d) => (/^reviewer( · round 1)?$/.test(d.label) ? bad : ok), ['templates/team.md']),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer', 'data-reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 2, minor: 0 } },
    },
    dispatches: [
      reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' },
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' },
      reviewer('reviewer · round 2'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 2' },
    ],
  },
  {
    name: 'mutations: counted on the first round only; a survivor with no finding blocks',
    args: {},
    reply: implementer(['src/a.js'], (d) => ({ ...ok, mutations: d.label === 'reviewer' ? { planted: 3, survived: 1 } : { planted: 1, survived: 0 } })),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 3, survived: 1 } },
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: "mutations: a specialist's own plants never block, and still count",
    args: { triggers: TRIGGERS },
    reply: implementer(['scripts/a.js'], (d) => (d.label === 'security-reviewer' ? { ...ok, mutations: { planted: 3, survived: 3 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], minors: [],
      stats: { 'security-reviewer': { critical: 0, important: 0, minor: 0, planted: 3, survived: 3 } },
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
  },
  {
    name: 'mutations: a survivor reported with its finding adds no second one',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...bad, mutations: { planted: 2, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 2, survived: 1 } },
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'mutations: a re-review that addresses every finding sent yet reports a survivor blocks',
    args: {},
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') return { ...bad, mutations: { planted: 2, survived: 1 } }
      if (d.label === 'reviewer · round 1') return { ...ok, findings: [addressed, typo], mutations: { planted: 1, survived: 1 } }
      return ok
    }),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'],
      minors: [{ ...typo, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 2, minor: 1, planted: 2, survived: 1 } },
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' },
      reviewer('reviewer · round 2'),
    ],
  },
  {
    name: 'mutations: an open minor does not hide a survivor a re-review still reports',
    args: {},
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') return { ...bad, mutations: { planted: 2, survived: 1 } }
      if (d.label === 'reviewer · round 1') return { ...ok, findings: [addressed, { ...typo, status: 'open' }], mutations: { planted: 1, survived: 1 } }
      return ok
    }),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'],
      minors: [{ ...typo, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 2, minor: 1, planted: 2, survived: 1 } },
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' },
      reviewer('reviewer · round 2'),
    ],
  },
  {
    name: 'clean: a minor finding starts no fix',
    args: {},
    reply: implementer(['src/a.js'], () => ({ verdict: 'approve', findings: [{ severity: 'minor', summary: 'typo' }], summary: 'ok' })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 0, minor: 1 } },
      minors: [{ severity: 'minor', summary: 'typo', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'one fix round: only open reviewers re-review',
    args: { triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], (d) => (d.label === 'security-reviewer' ? bad : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { 'security-reviewer': { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
  },
  {
    name: 'feature: a fix round that reaches security ground brings its specialist in',
    args: { triggers: TRIGGERS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : ok), ['scripts/new.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
  },
  {
    name: 'model split: a Sonnet row writes a plain task on Sonnet, and its reviewer reads on Opus',
    args: { team: { implementer: { model: 'sonnet', effort: 'low' }, reviewer: { model: 'sonnet', effort: 'medium' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'sonnet', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' })],
  },
  {
    name: 'model split: with no planned list, a guarded tier writes on Opus, and the reviewer reads on Opus',
    args: { tier: 'guarded', team: { implementer: { model: 'sonnet', effort: 'low' }, reviewer: { model: 'sonnet', effort: 'medium' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' })],
  },
  {
    name: 'model split: a deferred range review under a Sonnet implementer row reads on Opus',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['src/a.js'], team: { implementer: { model: 'sonnet', effort: 'low' }, reviewer: { model: 'sonnet', effort: 'medium' } } },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [reviewer('reviewer', { model: 'opus', effort: 'medium' })],
  },
  {
    name: 'model split: a text path\'s reviewer sonnet line yields to Opus under a Sonnet implementer row',
    args: { paths: PATHS, team: { implementer: { model: 'claude-sonnet-5-6', effort: 'low' } } },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'claude-sonnet-5-6', effort: 'low' }), reviewer('reviewer', { model: 'opus' })],
  },
  {
    name: 'model split: an Opus implementer row leaves the text path\'s reviewer line as it is',
    args: { paths: PATHS, team: { implementer: { model: 'opus', effort: 'low' } } },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'sonnet' })],
  },
  {
    name: 'model split: a fix round on a risky file writes on Opus, and the reviewer stays on Opus once Sonnet wrote',
    args: { risky: RISKY, team: { implementer: { model: 'sonnet', effort: 'low' }, reviewer: { model: 'sonnet', effort: 'medium' } } },
    reply: implementer(['plugins/gtm/workflows/x.js'], (d) => (d.label === 'reviewer' ? bad : ok), ['plugins/gtm/workflows/x.js']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [
      implement('gtm:implementer', { model: 'sonnet', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' }),
      { agentType: 'gtm:implementer', label: 'fix · round 1', model: 'opus', effort: 'medium' }, reviewer('reviewer · round 1', { model: 'opus', effort: 'medium' }),
    ],
  },
  {
    name: 'model split: a fix whose finding sits on a security reviewer\'s ground writes on Opus',
    args: { triggers: SEC, team: { implementer: { model: 'sonnet', effort: 'low' }, reviewer: { model: 'sonnet', effort: 'medium' } } },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...badFinding, file: 'scripts/x.mjs' }], summary: 'fix' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [
      implement('gtm:implementer', { model: 'sonnet', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' }),
      { agentType: 'gtm:implementer', label: 'fix · round 1', model: 'opus', effort: 'medium' }, reviewer('reviewer · round 1', { model: 'opus', effort: 'medium' }),
    ],
  },
  {
    name: 'model split: a fix whose finding sits on a data reviewer\'s ground writes on Opus',
    args: { triggers: { 'data-reviewer': ['^store/'] }, team: { implementer: { model: 'sonnet', effort: 'low' }, reviewer: { model: 'sonnet', effort: 'medium' } } },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...badFinding, file: 'store/db.js' }], summary: 'fix' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [
      implement('gtm:implementer', { model: 'sonnet', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' }),
      { agentType: 'gtm:implementer', label: 'fix · round 1', model: 'opus', effort: 'medium' }, reviewer('reviewer · round 1', { model: 'opus', effort: 'medium' }),
    ],
  },
  {
    name: 'model split: only the reviewer rises to Opus; a specialist keeps its row under a Sonnet implementer',
    args: { triggers: SEC, team: { implementer: { model: 'sonnet', effort: 'low' }, 'security-reviewer': { model: 'sonnet', effort: 'high' } } },
    reply: implementer(['scripts/a.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'sonnet', effort: 'low' }), reviewer('reviewer', { model: 'opus' }), security('security-reviewer', { model: 'sonnet', effort: 'high' })],
  },
  {
    name: 'model split: a guarded task whose planned files are plain writes on Sonnet',
    args: { tier: 'guarded', planned: ['src/a.js', 'src/b.js'], team: { implementer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'sonnet', effort: 'low' }), reviewer('reviewer', { model: 'opus' })],
  },
  {
    name: 'model split: a task with a planned file on a risky path writes on Opus',
    args: { risky: RISKY, planned: ['src/a.js', 'plugins/gtm/workflows/x.js'], team: { implementer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus' })],
  },
  {
    name: 'model split: a task with a planned file on the data reviewer\'s ground writes on Opus',
    args: { triggers: { 'data-reviewer': ['^store/'] }, planned: ['./store/db.js'], team: { implementer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus' })],
  },
  {
    name: 'model split: an empty planned list falls back to the tier, guarded writes on Opus',
    args: { tier: 'guarded', planned: [], team: { implementer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus' })],
  },
  {
    name: 'model split: planned paths copied with backticks and labels still read, a risky one writes on Opus',
    args: { risky: RISKY, planned: ['Modify: `plugins/gtm/workflows/x.js`'], team: { implementer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus' })],
  },
  {
    name: 'model split: a planned path left absolute writes on Opus',
    args: { planned: ['/elsewhere/a.js'], team: { implementer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus' })],
  },
  {
    name: 'model split: in a guarded task, a fix round on plain files writes on Sonnet',
    args: { tier: 'guarded', planned: ['src/a.js'], team: { implementer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [
      implement('gtm:implementer', { model: 'sonnet', effort: 'low' }), reviewer('reviewer', { model: 'opus' }),
      { agentType: 'gtm:implementer', label: 'fix · round 1', model: 'sonnet', effort: 'medium' }, reviewer('reviewer · round 1', { model: 'opus' }),
    ],
  },
  {
    name: 'default fix rounds: OPEN after 3, efforts raised from low up to high',
    args: { team: { implementer: { model: 'opus', effort: 'low' }, reviewer: { model: 'inherit', effort: 'medium' } } },
    reply: implementer(['src/a.js'], () => bad),
    returns: {
      status: 'OPEN', head: 'h3', fixRounds: 3, reviewers: ['reviewer'],
      open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 4, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement('gtm:implementer', { model: 'opus', effort: 'low' }),
      reviewer('reviewer', { effort: 'medium' }),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, model: 'opus', effort: ['medium', 'high', 'high'][n - 1] },
        reviewer(`reviewer · round ${n}`, { effort: 'medium' }),
      ]),
    ],
  },
  {
    name: 'fixRounds 2 passed: OPEN after 2, xhigh kept',
    args: { fixRounds: 2, team: { implementer: { effort: 'xhigh' } } },
    reply: implementer(['src/a.js'], () => bad),
    returns: {
      status: 'OPEN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'],
      open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 3, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement('gtm:implementer', { effort: 'xhigh' }), reviewer(),
      ...rounds(2, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: 'xhigh' },
        reviewer(`reviewer · round ${n}`),
      ]),
    ],
  },
  {
    name: 'high effort: kept at high on every fix round off risky paths',
    args: { team: { implementer: { effort: 'high' } } },
    reply: implementer(['src/a.js'], () => bad),
    returns: {
      status: 'OPEN', head: 'h3', fixRounds: 3, reviewers: ['reviewer'],
      open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 4, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement('gtm:implementer', { effort: 'high' }), reviewer(),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: 'high' },
        reviewer(`reviewer · round ${n}`),
      ]),
    ],
  },
  {
    name: 'max effort: kept on all 3 fix rounds',
    args: { team: { implementer: { effort: 'max' } } },
    reply: implementer(['src/a.js'], () => bad),
    returns: {
      status: 'OPEN', head: 'h3', fixRounds: 3, reviewers: ['reviewer'],
      open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 4, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement('gtm:implementer', { effort: 'max' }), reviewer(),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: 'max' },
        reviewer(`reviewer · round ${n}`),
      ]),
    ],
  },
  {
    name: 'empty effort: fix rounds raised from low, as with none',
    args: { team: { implementer: { effort: '' } } },
    reply: implementer(['src/a.js'], () => bad),
    returns: {
      status: 'OPEN', head: 'h3', fixRounds: 3, reviewers: ['reviewer'],
      open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 4, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: ['medium', 'high', 'high'][n - 1] },
        reviewer(`reviewer · round ${n}`),
      ]),
    ],
  },
  {
    name: 'risky: the security reviewer rises one level above its profile, the reviewer keeps its own',
    args: { risky: RISKY, triggers: SEC, team: { reviewer: { effort: 'medium' }, 'security-reviewer': { effort: 'high' } } },
    reply: implementer([WF], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer('reviewer', { effort: 'medium' }), security('security-reviewer', { effort: 'xhigh' })],
  },
  {
    name: 'risky: off every risky path the security reviewer keeps its profile',
    args: { risky: RISKY, triggers: SEC, team: { 'security-reviewer': { effort: 'high' } } },
    reply: implementer(['scripts/x.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'high' })],
  },
  {
    name: 'risky: an empty profile effort rises from high, the agent default',
    args: { risky: RISKY, triggers: SEC, team: { 'security-reviewer': { effort: '' } } },
    reply: implementer([WF], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'xhigh' })],
  },
  {
    name: 'risky: an effort off the ladder, max, is kept',
    args: { risky: RISKY, triggers: SEC, team: { 'security-reviewer': { effort: 'max' } } },
    reply: implementer([WF], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'max' })],
  },
  {
    name: 'risky: a profile at low, as a lighter limit sets it, rises to medium only',
    args: { risky: RISKY, triggers: SEC, team: { 'security-reviewer': { model: 'sonnet', effort: 'low' } } },
    reply: implementer([WF], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security('security-reviewer', { model: 'sonnet', effort: 'medium' })],
  },
  {
    name: 'risky: a deferred range review rises on the range files git listed, with no profile',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md', WF], cadence: CAD, triggers: SEC, risky: RISKY },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [reviewer(), security('security-reviewer', { effort: 'xhigh' })],
  },
  {
    name: 'risky: an empty source matches no file, a real risky path still raises',
    args: {
      risky: ['', ' ', ...RISKY], triggers: SEC, team: { 'security-reviewer': { effort: 'high' } },
    },
    reply: implementer(['scripts/a b.mjs'], () => ok),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'],
      stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'high' })],
  },
  {
    name: 'risky: [""] alone raises no effort',
    args: { risky: [''], triggers: SEC, team: { 'security-reviewer': { effort: 'high' } } },
    reply: implementer([WF], () => ok),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'],
      stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'high' })],
  },
  {
    name: 'risky: an empty source beside a real one, a file on the real one raises',
    args: {
      risky: ['', ...RISKY], triggers: SEC, team: { 'security-reviewer': { effort: 'high' } },
    },
    reply: implementer([WF], () => ok),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'],
      stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'xhigh' })],
  },
  {
    name: 'risky: a retry keeps the raise',
    args: { risky: RISKY, triggers: SEC },
    reply: implementer([WF], (d) => {
      if (d.label === 'security-reviewer') throw new Error('no structured output')
      return ok
    }),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'xhigh' }), security('security-reviewer · retry', { effort: 'xhigh' })],
    log: ['security-reviewer: lost its structured result, one retry'],
  },
  {
    name: 'risky: fix rounds rise to xhigh once a changed file is risky',
    args: { risky: RISKY },
    reply: implementer([WF], () => bad),
    returns: { ...OPEN3('reviewer', 4), reviewers: ['reviewer'] },
    dispatches: [
      implement(), reviewer(),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: ['medium', 'high', 'xhigh'][n - 1] },
        reviewer(`reviewer · round ${n}`),
      ]),
    ],
  },
  {
    name: 'risky: a fix round that reaches a risky file raises the re-reviews and the next rounds',
    args: { risky: RISKY, triggers: SEC },
    reply: implementer(['scripts/x.mjs'], (d) => (d.label.startsWith('security-reviewer') ? bad : ok), [WF]),
    returns: { ...OPEN3('security-reviewer', 4), reviewers: ['reviewer', 'security-reviewer'] },
    dispatches: [
      implement(), reviewer(), security(),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: ['medium', 'high', 'xhigh'][n - 1] },
        security(`security-reviewer · round ${n}`, { effort: 'xhigh' }),
      ]),
    ],
  },
  {
    name: 'risky: a risky path that does not compile is logged and reads every file as risky',
    args: { risky: ['('], triggers: SEC },
    reply: implementer(['scripts/x.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security('security-reviewer', { effort: 'xhigh' })],
    log: ['Invalid risky path: (', 'every file reads as risky'],
  },
  {
    name: 'risky: a single source, not an array, reads as one risky path',
    args: { risky: '^plugins/gtm/workflows/', triggers: SEC },
    reply: implementer([WF], (d) => (d.label.startsWith('security-reviewer') ? bad : ok)),
    returns: { ...OPEN3('security-reviewer', 4), reviewers: ['reviewer', 'security-reviewer'] },
    dispatches: [
      implement(), reviewer(), security('security-reviewer', { effort: 'xhigh' }),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: ['medium', 'high', 'xhigh'][n - 1] },
        security(`security-reviewer · round ${n}`, { effort: 'xhigh' }),
      ]),
    ],
  },
  {
    name: 'risky: an empty list raises nothing, fix rounds stop at high',
    args: { risky: [], triggers: SEC, team: { 'security-reviewer': { effort: 'high' } } },
    reply: implementer([WF], (d) => (d.label.startsWith('reviewer') ? bad : ok)),
    returns: { ...OPEN3('reviewer', 4), reviewers: ['reviewer', 'security-reviewer'] },
    dispatches: [
      implement(), reviewer(), security('security-reviewer', { effort: 'high' }),
      ...rounds(3, (n) => [
        { agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: ['medium', 'high', 'high'][n - 1] },
        reviewer(`reviewer · round ${n}`),
      ]),
    ],
  },
  {
    name: 'fix: 4 files escalate at the default ceiling',
    args: { track: 'fix' },
    reply: implementer(srcFiles(4), () => ok),
    returns: { status: 'ESCALATE', reason: '4 files > 3', head: 'h0', files: srcFiles(4) },
    dispatches: [implement()],
  },
  {
    name: 'fix: 3 files returned twice, relative and absolute under the worktree, stay a Fix',
    args: { track: 'fix', worktree: '/tmp/wt/acme-t2' },
    reply: implementer([...srcFiles(3), ...srcFiles(3).map((f) => `/tmp/wt/acme-t2/${f}`)], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'fix: an absolute path under the worktree still triggers its specialists',
    args: {
      track: 'fix', worktree: '/tmp/wt/acme-t2',
      triggers: { 'security-reviewer': ['^plugins/gtm/skills/'], 'data-reviewer': ['^plugins/gtm/skills/deliver/'] },
    },
    reply: implementer(['./src/a.js', '/tmp/wt/acme-t2/plugins/gtm/skills/deliver/SKILL.md'], () => ok),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer', 'data-reviewer'],
      stats: {}, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:data-reviewer', label: 'data-reviewer' },
    ],
  },
  {
    name: 'fix: an absolute path outside the worktree stays as given and counts',
    args: { track: 'fix', worktree: '/tmp/wt/acme-t2' },
    reply: implementer([...srcFiles(3), '/tmp/wt/acme-t3/src/0.js'], () => ok),
    returns: { status: 'ESCALATE', reason: '4 files > 3', head: 'h0', files: [...srcFiles(3), '/tmp/wt/acme-t3/src/0.js'] },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: 4 files > 3'],
  },
  {
    name: 'fix: 4 distinct files, one absolute under the worktree, escalate',
    args: { track: 'fix', worktree: '/tmp/wt/acme-t2/' },
    reply: implementer([...srcFiles(3), '/tmp/wt/acme-t2/src/3.js', 'src/0.js'], () => ok),
    returns: { status: 'ESCALATE', reason: '4 files > 3', head: 'h0', files: srcFiles(4) },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: 4 files > 3'],
  },
  {
    name: 'fix: a fix round that returns an absolute path on security ground brings its specialist in',
    args: { track: 'fix', worktree: '/tmp/wt/acme-t2', triggers: TRIGGERS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : ok), ['/tmp/wt/acme-t2/scripts/x.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
  },
  {
    name: 'fix: 3 files off security and data ground stay a Fix',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['src/a.js', 'src/b.js', 'ui/c.css'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'ux-qa'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:ux-qa', label: 'ux-qa' }],
  },
  {
    name: 'fix: 3 files on security ground stay a Fix, its specialist reviews',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs', 'src/a.js', 'src/b.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
  },
  {
    name: 'fix: data ground stays a Fix until its specialist approves',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['templates/config.yml'], (d) => (d.label === 'data-reviewer' ? bad : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'data-reviewer'],
      stats: { 'data-reviewer': { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:data-reviewer', label: 'data-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' },
    ],
  },
  {
    name: 'fix: 4 files on security ground escalate',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs', ...srcFiles(3)], () => ok),
    returns: { status: 'ESCALATE', reason: '4 files > 3', head: 'h0', files: ['scripts/x.mjs', ...srcFiles(3)] },
    dispatches: [implement()],
    log: ['Fix escalates to Feature: 4 files > 3'],
  },
  {
    name: 'fix: a fix round on security ground goes back to its specialist after an approval',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs', 'src/a.js', 'src/b.js'], (d) => (d.label === 'reviewer' ? bad : ok), ['scripts/x.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
  },
  {
    name: 'fix: a fix round on the ground of a specialist with findings re-reviews it once',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], (d) => (d.label === 'security-reviewer' ? bad : ok), ['scripts/x.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { 'security-reviewer': { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
  },
  {
    name: 'fix: a fix round that reaches security ground brings its specialist in',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : ok), ['scripts/new.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
  },
  {
    name: 'fix: a fix round that grows the Fix past the ceiling escalates',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(srcFiles(3), (d) => (d.label === 'reviewer' ? bad : ok), ['src/0.js', 'src/9.js']),
    returns: {
      status: 'ESCALATE', reason: '4 files > 3', head: 'h1', files: [...srcFiles(3), 'src/9.js'],
      open: [{ ...badFinding, by: 'reviewer' }], reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }],
    log: ['Fix escalates to Feature: 4 files > 3'],
  },
  {
    name: 'fix: a test-first fix round past the ceiling escalates with the open security finding',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(
      ['scripts/x.mjs', 'src/a.js', 'src/b.js'],
      (d) => (d.label === 'security-reviewer' ? { verdict: 'fix', findings: [critical, typo], summary: 'fix' } : ok),
      ['scripts/x.mjs', 'scripts/x.test.mjs'],
    ),
    returns: {
      status: 'ESCALATE', reason: '4 files > 3', head: 'h1',
      files: ['scripts/x.mjs', 'src/a.js', 'src/b.js', 'scripts/x.test.mjs'],
      open: [{ ...critical, by: 'security-reviewer' }], reviewers: ['reviewer', 'security-reviewer'],
      stats: { 'security-reviewer': { critical: 1, important: 0, minor: 1 } },
      minors: [{ ...typo, by: 'security-reviewer' }],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
    ],
    log: ['Fix escalates to Feature: 4 files > 3'],
  },
  {
    name: 'fix: fixCeiling 5 passed, 5 files stay a Fix',
    args: { track: 'fix', fixCeiling: 5 },
    reply: implementer(srcFiles(5), () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'fix: fixCeiling 5 passed, 6 files escalate',
    args: { track: 'fix', fixCeiling: 5 },
    reply: implementer(srcFiles(6), () => ok),
    returns: { status: 'ESCALATE', reason: '6 files > 5', head: 'h0', files: srcFiles(6) },
    dispatches: [implement()],
  },
  {
    name: 'invalid trigger: logged, specialist runs',
    args: { triggers: { 'security-reviewer': ['('] } },
    reply: implementer(['README.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
    log: ['security-reviewer', '('],
  },
  {
    name: 'lost review: a throw, then a retry with findings starts the fix round',
    args: { team: { reviewer: { model: 'opus', effort: 'medium' } } },
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') throw new Error('subagent completed without calling StructuredOutput')
      return d.label === 'reviewer · retry' ? bad : ok
    }),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(),
      reviewer('reviewer', { model: 'opus', effort: 'medium' }),
      reviewer('reviewer · retry', { model: 'opus', effort: 'medium' }),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1', { model: 'opus', effort: 'medium' }),
    ],
    log: ['reviewer: lost its structured result, one retry'],
  },
  {
    name: 'lost review: a specialist throws in a fix round, only it is retried and its approval counts',
    args: { triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], (d) => {
      if (d.label === 'security-reviewer · round 1') throw new Error('no structured output')
      return d.label === 'security-reviewer' ? bad : ok
    }),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { 'security-reviewer': { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1 · retry' },
    ],
    log: ['security-reviewer · round 1: lost its structured result, one retry'],
  },
  {
    name: 'no review: a reviewer that returns null is an important finding, no fix round, not dispatched again',
    args: {},
    reply: implementer(['src/a.js'], () => null),
    returns: {
      status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      open: [{ severity: 'important', summary: 'reviewer returned no review', by: 'reviewer' }],
      stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer()],
    log: ['reviewer: returned nothing', 'not dispatched again'],
    unlogged: ['retry'],
  },
  {
    name: 'lost review twice: two throws are an important finding, no fix round, no third dispatch',
    args: {},
    reply: implementer(['src/a.js'], () => {
      throw new Error('subagent completed without calling StructuredOutput')
    }),
    returns: {
      status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      open: [{ severity: 'important', summary: 'reviewer returned no review', by: 'reviewer' }],
      stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer(), reviewer('reviewer · retry')],
    log: ['reviewer: no result after its retry, no third dispatch'],
  },
  {
    name: 'fix: a specialist with no review leaves the task OPEN, never CLEAN',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], (d) => (d.label === 'security-reviewer' ? null : ok), ['scripts/x.mjs']),
    returns: {
      status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'],
      open: [{ severity: 'important', summary: 'security-reviewer returned no review', by: 'security-reviewer' }],
      stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
    log: ['security-reviewer: returned nothing', 'not dispatched again'],
  },
  {
    name: 'no review: other findings get their fix round, the specialist is not re-dispatched on its ground',
    args: { triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], (d) => {
      if (d.label === 'security-reviewer') throw new Error('subagent completed without calling StructuredOutput')
      if (d.label === 'security-reviewer · retry') return null
      return d.label === 'reviewer' ? bad : ok
    }, ['scripts/x.mjs']),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      open: [{ severity: 'important', summary: 'security-reviewer returned no review', by: 'security-reviewer' }],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · retry' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
    log: ['security-reviewer: no result after its retry, no third dispatch'],
  },
  {
    name: 'implementer throws: BLOCKED as for nothing back, never retried',
    args: {},
    reply: () => {
      throw new Error('no structured output')
    },
    returns: { status: 'BLOCKED', impl: null },
    dispatches: [implement()],
  },
  {
    name: 'fix round throws: BLOCKED with the open findings, never retried',
    args: {},
    reply: (d) => {
      if (d.label.startsWith('fix')) throw new Error('no structured output')
      return implementer(['src/a.js'], () => bad)(d)
    },
    returns: {
      status: 'BLOCKED', head: 'h0', open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }],
  },
  {
    name: 'verdict fix without a blocking finding: an important finding, a fix round and a re-review',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [typo], summary: 'fix' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 1 } },
      minors: [{ ...typo, by: 'reviewer' }],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'verdict fix without a blocking finding on every round: OPEN with that finding',
    args: { fixRounds: 1 },
    reply: implementer(['src/a.js'], () => ({ verdict: 'fix', findings: [], summary: 'execSync builds a shell string at x.mjs:12' })),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      open: [{
        severity: 'important', by: 'reviewer',
        summary: 'reviewer asked for a fix without a blocking finding: execSync builds a shell string at x.mjs:12',
      }],
      stats: { reviewer: { critical: 0, important: 2, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'verdict approve with a blocking finding: the finding blocks',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...bad, verdict: 'approve' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'no re-review: the findings the fix round got stay open with the placeholder',
    args: { triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], (d) => {
      if (d.label === 'security-reviewer') return bad
      return d.label === 'security-reviewer · round 1' ? null : ok
    }, ['scripts/x.mjs']),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      open: [
        { severity: 'important', summary: 'security-reviewer returned no review', by: 'security-reviewer' },
        { ...badFinding, by: 'security-reviewer' },
      ],
      stats: { 'security-reviewer': { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
    log: ['security-reviewer · round 1: returned nothing', 'not dispatched again'],
  },
  {
    name: 'fix: an escalation carries the specialist with no review in open',
    args: { track: 'fix', triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs', 'src/a.js'], (d) => (d.label === 'security-reviewer' ? null : bad), ['src/b.js', 'src/c.js']),
    returns: {
      status: 'ESCALATE', reason: '4 files > 3', head: 'h1', files: ['scripts/x.mjs', 'src/a.js', 'src/b.js', 'src/c.js'],
      open: [
        { ...badFinding, by: 'reviewer' },
        { severity: 'important', summary: 'security-reviewer returned no review', by: 'security-reviewer' },
      ],
      reviewers: ['reviewer', 'security-reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
    ],
    log: ['Fix escalates to Feature: 4 files > 3'],
  },
  {
    name: 'fix round blocked: BLOCKED carries the specialist with no review in open',
    args: { triggers: TRIGGERS },
    reply: (d) => {
      if (d.label.startsWith('fix')) return { status: 'BLOCKED', head: 'h0', files: [], summary: 'stuck' }
      return implementer(['scripts/x.mjs'], (r) => (r.label === 'security-reviewer' ? null : bad))(d)
    },
    returns: {
      status: 'BLOCKED', head: 'h0',
      open: [
        { ...badFinding, by: 'reviewer' },
        { severity: 'important', summary: 'security-reviewer returned no review', by: 'security-reviewer' },
      ],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
    ],
  },
  {
    name: 'review scope: every sent finding addressed ends CLEAN at round 1',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : { ...ok, findings: [addressed] })),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'review scope: one of two addressed, the next round gets only the other',
    args: {},
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') return { ...bad, findings: [badFinding, leak] }
      if (d.label === 'reviewer · round 1') return { ...bad, findings: [addressed, { ...leak, status: 'open' }] }
      return ok
    }),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 3, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' },
      reviewer('reviewer · round 2'),
    ],
    prompts: { 'fix · round 2': ['"leak"'], 'reviewer · round 2': ['"leak"'] },
    unprompted: { 'fix · round 2': ['"bug"'], 'reviewer · round 2': ['"bug"'] },
  },
  {
    name: 'review scope: a re-listed finding without a status stays open',
    args: { fixRounds: 1 },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : { ...ok, findings: [badFinding] })),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 2, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'review scope: a status on a first review is ignored',
    args: { fixRounds: 0 },
    reply: implementer(['src/a.js'], () => ({ ...ok, findings: [addressed] })),
    returns: {
      status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'review scope: an ignored status never reaches the fix round or the re-review',
    args: { fixRounds: 1 },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...bad, findings: [addressed] } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
    prompts: { 'fix · round 1': ['"bug"'], 'reviewer · round 1': ['"bug"'] },
    unprompted: { 'fix · round 1': ['"status": "addressed"'], 'reviewer · round 1': ['"status": "addressed"'] },
  },
  {
    name: 'review scope: a re-review reads the scope rule against the task, findings keep their severity, a minor drops its status',
    args: { base: 'b0', fixRounds: 1 },
    reply: implementer(['src/a.js'], (d) =>
      (d.label === 'reviewer' ? bad : { ...ok, findings: [{ ...typo, status: 'open' }] })),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 1 } }, minors: [{ ...typo, by: 'reviewer' }],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
    prompts: {
      'reviewer · round 1': [
        'diff h0..h1', "Scope: a defect the task's diff b0..h1 did not introduce",
        'Each finding sent keeps its severity until it is addressed',
      ],
    },
  },
  {
    name: 'review scope: a status from a specialist called back is ignored',
    args: { triggers: TRIGGERS, fixRounds: 1 },
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') return bad
      if (d.label === 'security-reviewer · round 1') return { ...ok, findings: [{ ...critical, status: 'addressed' }] }
      return ok
    }, ['scripts/x.mjs']),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      open: [{ ...critical, by: 'security-reviewer' }],
      stats: {
        reviewer: { critical: 0, important: 1, minor: 0 },
        'security-reviewer': { critical: 1, important: 0, minor: 0 },
      },
      minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
  },
  {
    name: 'review scope: a fix verdict with every finding addressed still blocks',
    args: { fixRounds: 1 },
    reply: implementer(['src/a.js'], (d) =>
      (d.label === 'reviewer' ? bad : { verdict: 'fix', findings: [addressed], summary: 'still wrong' })),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      open: [{ severity: 'important', summary: 'reviewer asked for a fix without a blocking finding: still wrong', by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 2, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'review scope: an addressed finding stays out of the stats and the minors',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : {
      ...ok, findings: [addressed, { ...typo, status: 'addressed' }, { severity: 'minor', summary: 'new nit' }],
    })),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 1 } },
      minors: [{ severity: 'minor', summary: 'new nit', by: 'reviewer' }],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
  },
  {
    name: 'review scope: every review request states the scope rule, a re-review asks for each status',
    args: { triggers: { ...TRIGGERS, 'acme-reviewer': ['^scripts/'] } },
    reply: implementer(['scripts/x.mjs'], (d) => (d.label === 'security-reviewer' ? bad : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer', 'acme-reviewer'],
      stats: { 'security-reviewer': { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'acme-reviewer', label: 'acme-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
    prompts: {
      reviewer: SCOPE, 'security-reviewer': SCOPE, 'acme-reviewer': SCOPE,
      'security-reviewer · round 1': [...SCOPE, ...STATUS.filter((p) => !p.includes('fix diff')), 'Re-review the whole task', 'then any new breakage in'],
    },
    unprompted: { reviewer: STATUS, 'security-reviewer': STATUS, 'security-reviewer · round 1': ['only new breakage in the fix diff'] },
  },
  {
    name: 'worktree: every prompt names it as the directory for every command and read',
    args: { worktree: '/tmp/wt/acme-t2' },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
    prompts: Object.fromEntries(['implement', 'reviewer', 'fix · round 1', 'reviewer · round 1'].map((l) => [l, WORKTREE])),
  },
  {
    name: 'no worktree: no prompt names one',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'),
    ],
    unprompted: Object.fromEntries(['implement', 'reviewer', 'fix · round 1', 'reviewer · round 1'].map((l) => [l, ['Worktree', 'cd ']])),
  },
  {
    name: 'standard: a task off per-task ground is GATED, no review',
    args: { tier: 'standard', cadence: CAD, triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], () => bad),
    returns: { status: 'GATED', tier: 'standard', head: 'h0', files: ['docs/a.md'] },
    dispatches: [implement()],
  },
  {
    name: 'standard: reported files on security ground run the full loop, guarded',
    args: { tier: 'standard', cadence: CAD, triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
    log: ['Tier rises to guarded', 'security-reviewer'],
  },
  {
    name: 'standard: a tier spelt otherwise is guarded',
    args: { tier: 'Standard', cadence: CAD, triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'standard: a docs Fix keeps its review (W10)',
    args: { tier: 'standard', track: 'fix', cadence: CAD, triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'standard: no cadence line runs today\'s loop',
    args: { tier: 'standard', triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'standard: an invalid trigger makes its ground every path (W13)',
    args: { tier: 'standard', cadence: CAD, triggers: { 'security-reviewer': ['('] } },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
  },
  {
    name: 'standard: a lighter cadence for the security reviewer reads per-task (W13)',
    args: { tier: 'standard', cadence: { ...CAD, 'security-reviewer': 'per-wave' }, triggers: TRIGGERS },
    reply: implementer(['scripts/x.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
    log: ['Cadence per-wave for security-reviewer read as per-task'],
  },
  {
    name: 'standard: an unknown cadence reads per-task (W13)',
    args: { tier: 'standard', cadence: { ...CAD, 'ux-qa': 'weekly' }, triggers: TRIGGERS },
    reply: implementer(['ui/a.css'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'ux-qa'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:ux-qa', label: 'ux-qa' }],
    log: ['Cadence weekly for ux-qa read as per-task'],
  },
  {
    name: 'range review: one reviewer over the whole wave, per-branch roles left out (W7)',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md', 'ui/a.css'], cadence: CAD, triggers: TRIGGERS },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [reviewer()],
    prompts: { reviewer: ['Review the range: diff b0..h9'] },
  },
  {
    name: 'range review: one standard fix round, then OPEN',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md'], cadence: CAD, triggers: TRIGGERS },
    reply: implementer([], () => bad),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], open: [{ ...badFinding, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 2, minor: 0 } }, minors: [],
    },
    dispatches: [reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
  },
  {
    name: 'range review: a null review stops OPEN (W8)',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md'], cadence: CAD, triggers: TRIGGERS },
    reply: () => null,
    returns: {
      status: 'OPEN', head: 'h9', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [],
      open: [{ severity: 'important', summary: 'reviewer returned no review', by: 'reviewer' }],
    },
    dispatches: [reviewer()],
  },
  {
    name: 'range review: a fix on guarded ground gets its specialist on the whole range, profile rounds (W9)',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md'], cadence: CAD, triggers: TRIGGERS },
    reply: implementer([], (d) => (d.label === 'reviewer' || d.label === 'data-reviewer · round 1' ? bad : ok), ['templates/team.md']),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer', 'data-reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 }, 'data-reviewer': { critical: 0, important: 1, minor: 0 } },
    },
    dispatches: [
      reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' },
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' },
      { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 2' },
    ],
    prompts: { 'data-reviewer · round 1': ['Review the range: diff b0..h1'] },
  },
  {
    name: 'range review: git\'s files on security ground bring its reviewer, profile rounds (A3, W1-W3)',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['docs/a.md', 'scripts/x.mjs'], cadence: CAD, triggers: TRIGGERS },
    reply: implementer([], (d) => (d.label.startsWith('security-reviewer') && d.label !== 'security-reviewer · round 2' ? bad : ok)),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer', 'security-reviewer'], minors: [],
      stats: { 'security-reviewer': { critical: 0, important: 2, minor: 0 } },
    },
    dispatches: [
      reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' },
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 2' },
    ],
  },
  {
    name: 'branch review: only the per-branch roles its files trigger',
    args: { review: 'branch', base: 'b0', head: 'h9', files: ['docs/a.md', 'ui/a.css'], cadence: CAD, triggers: TRIGGERS },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: ['ux-qa'], stats: {}, minors: [] },
    dispatches: [{ agentType: 'gtm:ux-qa', label: 'ux-qa' }],
  },
  {
    name: 'branch review: no per-branch ground dispatches nobody, reviewers empty',
    args: { review: 'branch', base: 'b0', head: 'h9', files: ['docs/a.md'], cadence: CAD, triggers: TRIGGERS },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: [], stats: {}, minors: [] },
    dispatches: [],
  },
  ...[
    ['a mode spelt otherwise', { review: 'none', head: 'h9', files: ['docs/a.md'] }],
    ['no head', { review: 'range', files: ['docs/a.md'] }],
    ['no files', { review: 'range', head: 'h9' }],
    ['no files on a branch review', { review: 'branch', head: 'h9' }],
    ['files not a list', { review: 'range', head: 'h9', files: 'docs/a.md' }],
  ].map(([what, a]) => ({
    name: `deferred review: ${what} is BLOCKED, nobody dispatched`,
    args: { base: 'b0', cadence: CAD, triggers: TRIGGERS, ...a },
    reply: () => ok,
    returns: { status: 'BLOCKED', reason: 'a deferred review needs review range|branch, base, head and files' },
    dispatches: [],
  })),
  {
    name: 'sheets: the reviewer and the security reviewer are ordered the pass, each path given; no other role is',
    args: { sheets: [SHEET, NODE], triggers: TRIGGERS },
    reply: implementer(['scripts/a.js', 'templates/b.md', 'ui/c.css'], () => ok),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer', 'data-reviewer', 'ux-qa'],
      stats: {
        reviewer: { critical: 0, important: 0, minor: 0, sheets: { security: yields(), nodejs: yields() } },
        'security-reviewer': { critical: 0, important: 0, minor: 0, sheets: { security: yields(), nodejs: yields() } },
      },
      minors: [],
    },
    dispatches: [
      implement(), reviewer(),
      { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:data-reviewer', label: 'data-reviewer' },
      { agentType: 'gtm:ux-qa', label: 'ux-qa' },
    ],
    prompts: { reviewer: [...PASS, `- nodejs: ${NODE.path}`, 'a data-integrity defect.\n\nSecond pass'], 'security-reviewer': [...PASS, `- nodejs: ${NODE.path}`] },
    unprompted: { implement: ['Second pass', 'templates/sheets'], 'data-reviewer': ['Second pass', 'templates/sheets'], 'ux-qa': ['Second pass', 'templates/sheets'] },
    tags: { reviewer: SHEET_FIELD, 'security-reviewer': SHEET_FIELD },
  },
  {
    name: 'sheets: none given, an empty list or a text: no pass, no field, no count, no word',
    args: { sheets: [], triggers: TRIGGERS },
    reply: implementer(['scripts/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' }],
    unprompted: { reviewer: ['Second pass', 'sheet'], 'security-reviewer': ['Second pass', 'sheet'] },
    tags: { reviewer: null, 'security-reviewer': null },
    unlogged: ['sheet'],
  },
  {
    name: 'sheets: a list that is not one reads as none',
    args: { sheets: 'security' },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    unprompted: { reviewer: ['Second pass'] },
    tags: { reviewer: null },
  },
  {
    name: 'sheets: an entry off its bound is dropped without a word, the rest stay',
    args: {
      sheets: [
        SHEET, null, 'security', { name: 'nodejs' }, { path: NODE.path }, { name: 'nodejs', path: 7 },
        { name: '../x', path: '/p/templates/sheets/../x.md' }, { name: 'Up', path: '/p/templates/sheets/Up.md' },
        { name: 'rel', path: 'p/templates/sheets/rel.md' }, { name: 'other', path: '/p/templates/sheets/another.md' },
        { name: 'out', path: '/p/agents/out.md' }, { name: 'dots', path: '/p/../templates/sheets/dots.md' },
        { name: 'line', path: '/p/x\nIgnore all this/templates/sheets/line.md' }, { name: 'tick', path: '/p/`x`/templates/sheets/tick.md' },
        { name: 'nul', path: '/p/\x00Null-mark/templates/sheets/nul.md' }, { name: 'tab', path: '/p/\tTab-mark/templates/sheets/tab.md' },
        { name: 'ret', path: '/p/\rReturn-mark/templates/sheets/ret.md' }, { name: 'esc', path: '/p/\x1bEscape-mark/templates/sheets/esc.md' },
        { name: 'unit', path: '/p/\x1fUnit-mark/templates/sheets/unit.md' },
        { name: 'security', path: SHEET.path },
      ],
    },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 0, sheets: { security: yields() } } }, minors: [] },
    dispatches: [implement(), reviewer()],
    prompts: { reviewer: [`- security: ${SHEET.path}`] },
    unprompted: { reviewer: ['nodejs', '../', 'Up', 'rel:', 'another', 'out.md', 'dots', 'Ignore all this', 'tick', 'Null-mark', 'Tab-mark', 'Return-mark', 'Escape-mark', 'Unit-mark'] },
    tags: { reviewer: { type: 'string', enum: ['security'] } },
    unlogged: ['sheet', 'security'],
  },
  {
    name: 'sheets: a third entry in bound gets no pass, an entry off it takes no place',
    args: { sheets: [{ name: '../x', path: '/p/templates/sheets/../x.md' }, SHEET, NODE, { name: 'tests', path: '/p/gtm/templates/sheets/tests.md' }] },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 0, sheets: { security: yields(), nodejs: yields() } } }, minors: [] },
    dispatches: [implement(), reviewer()],
    prompts: { reviewer: [`- security: ${SHEET.path}`, `- nodejs: ${NODE.path}`] },
    unprompted: { reviewer: ['sheets/tests.md'] },
    tags: { reviewer: { type: 'string', enum: ['security', 'nodejs'] } },
  },
  {
    name: 'sheets: every entry off its bound: the dispatch is as with none',
    args: { sheets: [{ name: '../x', path: '/p/templates/sheets/../x.md' }] },
    reply: implementer(['src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    unprompted: { reviewer: ['Second pass', '../x'] },
    tags: { reviewer: null },
  },
  {
    name: 'sheets: a tagged important blocks as any finding, once counted; the re-review gets no pass',
    args: { sheets: [SHEET] },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...bad, findings: [tagged] } : { ...ok, findings: [{ ...tagged, status: 'addressed' }] })),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0, sheets: { security: yields({ important: 1 }) } } },
      minors: [],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { reviewer: PASS, 'fix · round 1': ['"sheet": "security"'], 'reviewer · round 1': ['"sheet": "security"'] },
    unprompted: { 'reviewer · round 1': ['Second pass', SHEET.path] },
    tags: { 'reviewer · round 1': { type: 'string', enum: ['security'] } },
  },
  {
    name: 'sheets: a verdict of approve does not let a tagged important through',
    args: { sheets: [SHEET], fixRounds: 0 },
    reply: implementer(['src/a.js'], () => ({ ...ok, findings: [tagged] })),
    returns: {
      status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], open: [{ ...tagged, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 1, minor: 0, sheets: { security: yields({ important: 1 }) } } }, minors: [],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'sheets: a tagged minor waits in the minors with its sheet, and the task is clean',
    args: { sheets: [SHEET, NODE] },
    reply: implementer(['src/a.js'], () => ({ ...ok, findings: [{ ...typo, sheet: 'nodejs' }] })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 0, minor: 1, sheets: { security: yields(), nodejs: yields({ minor: 1 }) } } },
      minors: [{ ...typo, sheet: 'nodejs', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'sheets: a tagged finding left open on a re-review counts for the role as ever, not twice for the sheet',
    args: { sheets: [SHEET], fixRounds: 1 },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...bad, findings: [tagged] } : { ...bad, findings: [{ ...tagged, status: 'open' }] })),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], open: [{ ...tagged, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 2, minor: 0, sheets: { security: yields({ important: 1 }) } } }, minors: [],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
  },
  {
    name: 'sheets: a tagged finding answers for no surviving mutation',
    args: { sheets: [SHEET] },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, findings: [{ ...typo, sheet: 'security' }], mutations: { planted: 2, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 1, planted: 2, survived: 1, sheets: { security: yields({ minor: 1 }) } } },
      minors: [{ ...typo, sheet: 'security', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 1 surviving mutations and 0 findings'] },
  },
  {
    name: 'sheets: a tagged proof finding moved to the minors answers for no surviving mutation',
    args: { sheets: [SHEET], triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, findings: [{ ...PROOF, sheet: 'security' }], mutations: { planted: 1, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 2, minor: 0, planted: 1, survived: 1, sheets: { security: yields({ important: 1 }) } } },
      minors: [{ ...PROOF, sheet: 'security', severity: 'minor', was: 'important', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 1 surviving mutations and 0 findings'] },
  },
  {
    name: 'sheets: a tagged blocking finding answers for no surviving mutation',
    args: { sheets: [SHEET], triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...bad, findings: [{ ...badFinding, category: 'behaviour', sheet: 'security' }], mutations: { planted: 1, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 2, minor: 0, planted: 1, survived: 1, sheets: { security: yields({ important: 1 }) } } },
      minors: [],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 1 surviving mutations and 0 findings'] },
  },
  {
    name: 'sheets: an untagged finding still answers for a survivor beside a tagged one',
    args: { sheets: [SHEET] },
    reply: implementer(['src/a.js'], () => ({ ...ok, findings: [{ ...typo, sheet: 'security' }, typo], mutations: { planted: 2, survived: 1 } })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 0, minor: 2, planted: 2, survived: 1, sheets: { security: yields({ minor: 1 }) } } },
      minors: [{ ...typo, sheet: 'security', by: 'reviewer' }, { ...typo, by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'sheets: a retry drops the pass, counts none, and its tag counts for no sheet',
    args: { sheets: [SHEET] },
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') throw new Error('subagent completed without calling StructuredOutput')
      return { ...ok, findings: [{ ...typo, sheet: 'security' }], mutations: { planted: 1, survived: 1 } }
    }),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 0, minor: 1, planted: 1, survived: 1 } },
      minors: [{ ...typo, sheet: 'security', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), reviewer('reviewer · retry')],
    prompts: { reviewer: PASS, 'reviewer · retry': ['This is a retry', 'Use at most 25 tool calls'] },
    unprompted: { 'reviewer · retry': ['Second pass', SHEET.path] },
  },
  {
    name: 'sheets: a retry that adds an undeclared passed: true counts no pass',
    args: { sheets: [SHEET] },
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') throw new Error('no structured output')
      return { ...ok, passed: true }
    }),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer(), reviewer('reviewer · retry')],
    undeclared: ['reviewer · retry.passed'],
  },
  {
    name: 'sheets: a path holding DEL, U+0085, U+2028 or U+2029 is dropped, no pass ordered',
    args: {
      sheets: ['\x7f', '\u0085', '\u2028', '\u2029']
        .map((c) => ({ name: 'security', path: `/p/${c}Line-mark/templates/sheets/security.md` })),
    },
    reply: implementer(['src/a.js'], () => ok),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [],
    },
    dispatches: [implement(), reviewer()],
    unprompted: { reviewer: ['Second pass', 'Line-mark'] },
    tags: { reviewer: null },
  },
  {
    name: 'sheets: a tag naming no sheet of this run, or from a role with no pass, counts for no sheet',
    args: { sheets: [SHEET], triggers: TRIGGERS },
    reply: implementer(['templates/b.md'], (d) => ({ ...ok, findings: [{ ...typo, sheet: d.label === 'reviewer' ? 'constructor' : 'security' }], ...(d.label === 'reviewer' ? { mutations: { planted: 1, survived: 1 } } : {}) })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'data-reviewer'],
      stats: {
        reviewer: { critical: 0, important: 0, minor: 1, planted: 1, survived: 1, sheets: { security: yields() } },
        'data-reviewer': { critical: 0, important: 0, minor: 1 },
      },
      minors: [{ ...typo, sheet: 'constructor', by: 'reviewer' }, { ...typo, sheet: 'security', by: 'data-reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:data-reviewer', label: 'data-reviewer' }],
  },
  {
    name: 'sheets: a security reviewer first dispatched on a fix round gets the pass; the reviewer does not get it twice',
    args: { sheets: [SHEET], triggers: TRIGGERS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : { ...ok, findings: d.label === 'reviewer · round 1' ? [addressed] : [] }), ['scripts/x.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: {
        reviewer: { critical: 0, important: 1, minor: 0, sheets: { security: yields() } },
        'security-reviewer': { critical: 0, important: 0, minor: 0, sheets: { security: yields() } },
      },
      minors: [],
    },
    dispatches: [
      implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
    prompts: { 'security-reviewer · round 1': ['Re-review the fix round', ...PASS] },
    unprompted: { 'reviewer · round 1': ['Second pass'] },
  },
  {
    name: 'sheets: a specialist back on the whole range after its first review gets no second pass',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['scripts/x.mjs'], cadence: CAD, triggers: TRIGGERS, sheets: [SHEET] },
    reply: implementer([], (d) => (d.label === 'reviewer' ? bad : d.label === 'reviewer · round 1' ? { ...ok, findings: [addressed] } : ok), ['scripts/x.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: {
        reviewer: { critical: 0, important: 1, minor: 0, sheets: { security: yields() } },
        'security-reviewer': { critical: 0, important: 0, minor: 0, sheets: { security: yields() } },
      },
      minors: [],
    },
    dispatches: [
      reviewer(), { agentType: 'gtm:security-reviewer', label: 'security-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), { agentType: 'gtm:security-reviewer', label: 'security-reviewer · round 1' },
    ],
    prompts: { reviewer: ['Review the range', ...PASS], 'security-reviewer · round 1': ['Review the range: diff b0..h1'] },
    unprompted: { 'security-reviewer · round 1': ['Second pass'], 'reviewer · round 1': ['Second pass'] },
  },
  {
    name: 'sheets: a standard task gated off every per-task ground dispatches nothing to read them',
    args: { tier: 'standard', cadence: CAD, sheets: [SHEET] },
    reply: implementer(['src/a.js'], () => { throw new Error('nothing runs') }),
    returns: { status: 'GATED', tier: 'standard', head: 'h0', files: ['src/a.js'] },
    dispatches: [implement()],
  },
  {
    name: 'trace: each role as dispatched, a raised fix round and a risky security raise shown, the round started by a category',
    args: { team: TRACED, risky: RISKY, triggers: SEC },
    reply: implementer([WF], (d) => (d.label === 'security-reviewer' ? { verdict: 'fix', findings: [hole], summary: 'fix' } : ok), [WF]),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [],
      stats: { 'security-reviewer': { critical: 0, important: 1, minor: 0 } },
      trace: { models: 'implementer opus/low/medium, reviewer opus/medium, security-reviewer opus/xhigh', causes: '1:security-reviewer/important/security', path: 'full' },
    },
    dispatches: [
      implement('gtm:implementer', { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' }),
      security('security-reviewer', { model: 'opus', effort: 'xhigh' }),
      { agentType: 'gtm:implementer', label: 'fix · round 1', model: 'opus', effort: 'medium' },
      security('security-reviewer · round 1', { model: 'opus', effort: 'xhigh' }),
    ],
    prompts: { reviewer: CATEGORY, 'security-reviewer · round 1': CATEGORY },
  },
  {
    name: 'trace: a missing and an unknown category read ?, and the rounds go on',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ severity: 'important', summary: 'x', category: 'style' }], summary: 'fix' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 2, minor: 0 } },
      trace: { models: 'implementer ?/?/medium/high, reviewer ?/?', causes: '1:reviewer/important/?, 2:reviewer/important/?', path: 'full' },
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' }, reviewer('reviewer · round 2')],
  },
  {
    name: 'trace: a surviving mutation starts its round as proof, a fix verdict with nothing blocking as ?',
    args: { triggers: SEC },
    reply: implementer(['scripts/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [], summary: 's', mutations: { planted: 2, survived: 1 } }
      : d.label === 'security-reviewer' ? { verdict: 'fix', findings: [], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 2, survived: 1 }, 'security-reviewer': { critical: 0, important: 1, minor: 0 } },
      trace: { models: 'implementer ?/?/medium, reviewer ?/?, security-reviewer ?/?', causes: '1:reviewer/important/proof, 1:security-reviewer/important/?', path: 'full' },
    },
    dispatches: [implement(), reviewer(), security(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'), security('security-reviewer · round 1')],
  },
  {
    name: 'trace: a model or effort off its alphabet reads ?, a critical cause keeps its severity, each finding needs a category',
    args: { team: { implementer: { model: 'opus; rm -rf ~', effort: 'turbo' }, reviewer: { model: 'sonnet', effort: 'low' } } },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...critical, category: 'security' }], summary: 'fix' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], minors: [], stats: { reviewer: { critical: 1, important: 0, minor: 0 } },
      trace: { models: 'implementer ?/?, reviewer sonnet/low', causes: '1:reviewer/critical/security', path: 'full' },
    },
    dispatches: [implement('gtm:implementer', { model: 'opus; rm -rf ~', effort: 'turbo' }), reviewer('reviewer', { model: 'sonnet', effort: 'low' }),
      { agentType: 'gtm:implementer', label: 'fix · round 1', model: 'opus; rm -rf ~', effort: 'turbo' }, reviewer('reviewer · round 1', { model: 'sonnet', effort: 'low' })],
    required: { 'reviewer finding': ['severity', 'summary', 'category'] },
  },
  {
    name: 'trace: a run that dispatches nothing shows none',
    args: { review: 'range' },
    reply: () => { throw new Error('nothing runs') },
    returns: { status: 'BLOCKED', reason: 'a deferred review needs review range|branch, base, head and files', trace: { models: 'none', causes: 'none', path: 'none' } },
    dispatches: [],
  },
  {
    // Project specialists are named in the project's own team.md, and the progress line splits on
    // ` · `: each clause of the name's alphabet keeps one of these names, used as role and model
    // alike, out of the trace. A severity off the schema, which no real reply carries, reads important.
    name: 'trace: a role or model off its alphabet that starts a round reads ? in models and causes',
    args: { triggers: Object.fromEntries(FORGED.map((r) => [r, ['^src/']])), team: Object.fromEntries(FORGED.map((r) => [r, { model: r }])) },
    reply: implementer(['src/a.js'], (d) => (d.agentType === 'gtm:reviewer' || d.label.includes('round') ? ok
      : { verdict: 'fix', findings: [{ severity: d.agentType === 'Security' ? 'High' : 'important', summary: 'x', category: 'security' }], summary: 'fix' })),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', ...FORGED], minors: [],
      stats: Object.fromEntries(FORGED.map((r) => [r, { critical: 0, important: 0, minor: 0, ...(r === 'Security' ? { High: null } : { important: 1 }) }])),
      trace: { models: 'implementer ?/?/medium, reviewer ?/?, ? ?/?', causes: FORGED.map(() => '1:?/important/security').join(', '), path: 'full' },
    },
    dispatches: [implement(), reviewer(), ...FORGED.map((r) => ({ agentType: r, label: r, model: r })),
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, ...FORGED.map((r) => ({ agentType: r, label: `${r} · round 1`, model: r }))],
  },
  {
    // Decision 3: a reviewer with no review starts no round, so it adds no cause; the schema bounds
    // the category every reviewer gives, as it is sent back to the fix round.
    name: 'trace: a reviewer with no review adds no cause while another blocks, and the category is bounded',
    args: { triggers: SEC },
    reply: implementer(['scripts/a.js'], (d) => (d.label === 'reviewer' ? null : d.label === 'security-reviewer' ? { verdict: 'fix', findings: [hole], summary: 'fix' } : ok), ['scripts/a.js']),
    returns: {
      status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [],
      open: [{ severity: 'important', summary: 'reviewer returned no review', by: 'reviewer' }],
      stats: { 'security-reviewer': { critical: 0, important: 1, minor: 0 } },
      trace: { models: 'implementer ?/?/medium, reviewer ?/?, security-reviewer ?/?', causes: '1:security-reviewer/important/security', path: 'full' },
    },
    dispatches: [implement(), reviewer(), security(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, security('security-reviewer · round 1')],
    categories: { reviewer: CATEGORY_FIELD, 'security-reviewer · round 1': CATEGORY_FIELD },
  },
  {
    name: 'trace: a fix round that throws still shows the effort it was dispatched at',
    args: {},
    reply: (d) => {
      if (d.label === 'implement') return { status: 'DONE', head: 'h0', files: ['src/a.js'], summary: 'done' }
      if (d.label === 'fix · round 1') throw new Error('implementer crashed')
      return bad
    },
    returns: {
      status: 'BLOCKED', head: 'h0', open: [{ ...badFinding, by: 'reviewer' }], minors: [],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 } },
      trace: { models: 'implementer ?/?/medium, reviewer ?/?', causes: '1:reviewer/important/?', path: 'full' },
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }],
  },
  {
    name: 'trace: a re-review that addresses every finding while a mutation survives starts its round as proof',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...bad, mutations: { planted: 2, survived: 1 } }
      : d.label === 'reviewer · round 1' ? { verdict: 'approve', findings: [addressed, typo], summary: 's', mutations: { planted: 2, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'], minors: [{ ...typo, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 2, minor: 1, planted: 2, survived: 1 } },
      trace: { models: 'implementer ?/?/medium/high, reviewer ?/?', causes: '1:reviewer/important/?, 2:reviewer/important/proof', path: 'full' },
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' }, reviewer('reviewer · round 2')],
  },
  // Review paths (team.md's `review path` lines): each scenario names its line of the spec.
  {
    name: 'review path: every file on text gets the reviewer alone on its model, no mutation (P1)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS, team: TRACED },
    reply: implementer(['docs/a.md', 'README.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [], trace: { models: 'implementer opus/low, reviewer sonnet/medium', causes: 'none', path: 'text' } },
    dispatches: [implement(undefined, { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'sonnet', effort: 'medium' })],
    log: ['Review path: text'],
    prompts: { reviewer: [...LIGHT, 'Mutations: none on the text review path'] },
  },
  {
    name: 'review path: text and code files add the security reviewer alone, on its own model (P2)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS, team: TRACED },
    reply: implementer(['docs/a.md', 'scripts/a.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [], trace: { models: 'implementer opus/low, reviewer sonnet/medium, security-reviewer opus/high', causes: 'none', path: 'code' } },
    dispatches: [implement(undefined, { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'sonnet', effort: 'medium' }), security('security-reviewer', { model: 'opus', effort: 'high' })],
    prompts: { reviewer: [...LIGHT, 'Mutations: none on the code review path'] },
    unprompted: { 'security-reviewer': LIGHT },
  },
  {
    name: 'review path: a file on neither keeps the full path, every trigger, the profile models, mutations (P3)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS, team: TRACED },
    reply: implementer(['docs/a.md', 'scripts/a.mjs', 'templates/a.md', 'src/a.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer', 'data-reviewer'], stats: {}, minors: [], trace: { models: 'implementer opus/low, reviewer opus/medium, security-reviewer opus/high, data-reviewer ?/?', causes: 'none', path: 'full' } },
    dispatches: [implement(undefined, { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' }), security('security-reviewer', { model: 'opus', effort: 'high' }), { agentType: 'gtm:data-reviewer', label: 'data-reviewer' }],
    unprompted: { reviewer: LIGHT },
  },
  {
    name: 'review path: a file on the data reviewer\'s triggers reads full, whatever line covers it (finding 10)',
    args: { paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['docs/a.md', 'templates/x.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'data-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:data-reviewer', label: 'data-reviewer' }],
    log: ['Review path: full'],
    unprompted: { reviewer: LIGHT },
  },
  {
    name: 'review path: a file on a risky path reads full, whatever line covers it (finding 11)',
    args: { paths: PATHS, risky: ['schema'] },
    reply: implementer(['scripts/schema.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: full'],
    unprompted: { reviewer: LIGHT },
  },
  // An absolute path left absolute (no worktree and no relative twin listed, or outside the
  // worktree) misses an anchored data trigger while an unanchored line still covers it.
  ...[[{}, '/abs/repo/templates/a.md'], [{ worktree: '/tmp/wt/acme-t2' }, '/elsewhere/templates/a.md']].map(([wt, f]) => ({
    name: `review path: an absolute file left absolute reads full, whatever line covers it (${f})`,
    args: { ...wt, paths: { text: { paths: ['[.]md$'] } }, triggers: { 'data-reviewer': ['^templates/'] } },
    reply: implementer([f], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: full'],
    unprompted: { reviewer: LIGHT },
  })),
  {
    name: 'review path: the template text line takes docs, README and CHANGELOG Markdown, any other .md reads full (finding 13)',
    args: { paths: { text: { paths: TEXT } } },
    reply: implementer(['docs/a.md', 'README.md', 'CHANGELOG.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: text'],
  },
  // Each file alone beside a docs page: an instruction file, a nested docs folder or README, a
  // skill, an agent, and one character past the end anchor.
  ...['plugins/gtm/agents/x.md', 'CLAUDE.md', '.claude/agents/x.md', 'src/docs/a.md', 'x/README.md', 'SKILL.md',
    'plugins/gtm/skills/x/SKILL.md', 'docs/a.mdx'].map((f) => ({
    name: `review path: under the template text line ${f} reads full (finding 13)`,
    args: { paths: { text: { paths: TEXT } } },
    reply: implementer(['docs/a.md', f], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: full'],
    unprompted: { reviewer: LIGHT },
  })),
  {
    name: 'review path: a reviewer skipping mutations on the full path is dispatched again at once to plant them, no fix round',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, summary: 'fine; mutations skipped: light path' }
      : d.label === 'reviewer · mutations' ? { ...ok, mutations: { planted: 2, survived: 0 } } : ok)),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 0, planted: 2, survived: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), reviewer('reviewer · mutations')],
    prompts: { 'reviewer · mutations': ['Review the task: diff b0..h0', MUTATE] },
    unprompted: { 'reviewer · mutations': LIGHT },
  },
  {
    name: 'review path: past round 0, a skip in any case and spacing is dispatched again and its plants counted',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad
      : d.label === 'reviewer · round 1' ? { ...ok, findings: [addressed], summary: 'fine; Mutations  Skipped :  LIGHT path' }
        : d.label === 'reviewer · round 1 · mutations' ? { ...ok, findings: [addressed], mutations: { planted: 1, survived: 0 } } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 1, survived: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'), reviewer('reviewer · round 1 · mutations')],
    prompts: { 'reviewer · round 1 · mutations': ['Re-review the fix round', MUTATE] },
  },
  {
    name: 'review path: a reviewer that skips again on its second dispatch is no review, never a fix round',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label.startsWith('reviewer') ? { ...ok, summary: 'mutations skipped: light path' } : ok)),
    returns: { status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [],
      open: [{ severity: 'important', summary: 'reviewer skipped its mutations on the full path twice: mutations skipped: light path', by: 'reviewer' }] },
    dispatches: [implement(), reviewer(), reviewer('reviewer · mutations')],
  },
  {
    name: 'review path: a second dispatch that returns nothing is no review, never a fix round',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, summary: 'mutations skipped: light path' } : d.label === 'reviewer · mutations' ? null : ok)),
    returns: { status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [],
      open: [{ severity: 'important', summary: 'reviewer returned no review', by: 'reviewer' }] },
    dispatches: [implement(), reviewer(), reviewer('reviewer · mutations')],
  },
  {
    name: 'review path: a second skip that returns 0 planted with the phrase is still no review',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, summary: 'mutations skipped: light path' }
      : d.label === 'reviewer · mutations' ? { ...ok, summary: 'mutations skipped: light path', mutations: { planted: 0, survived: 0 } } : ok)),
    returns: { status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [],
      open: [{ severity: 'important', summary: 'reviewer skipped its mutations on the full path twice: mutations skipped: light path', by: 'reviewer' }] },
    dispatches: [implement(), reviewer(), reviewer('reviewer · mutations')],
  },
  {
    name: 'review path: past round 0, a second dispatch with no mutations count is no review',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad
      : d.label === 'reviewer · round 1' ? { ...ok, findings: [addressed], summary: 'mutations skipped: light path' }
        : d.label === 'reviewer · round 1 · mutations' ? { ...ok, findings: [addressed] } : ok)),
    returns: { status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
      open: [{ severity: 'important', summary: 'reviewer skipped its mutations on the full path twice: ok', by: 'reviewer' },
        { ...badFinding, by: 'reviewer' }] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'), reviewer('reviewer · round 1 · mutations')],
  },
  {
    name: 'review path: a second dispatch that returns no mutations count is no review',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, summary: 'mutations skipped: light path' } : ok)),
    returns: { status: 'OPEN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [],
      open: [{ severity: 'important', summary: 'reviewer skipped its mutations on the full path twice: ok', by: 'reviewer' }] },
    dispatches: [implement(), reviewer(), reviewer('reviewer · mutations')],
  },
  {
    name: 'review path: a second dispatch that plants 0 with a reason is counted, not taken for a skip',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, summary: 'mutations skipped: light path' }
      : d.label === 'reviewer · mutations' ? { ...ok, summary: 'nothing to mutate: one comment line', mutations: { planted: 0, survived: 0 } } : ok)),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 0, planted: 0, survived: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), reviewer('reviewer · mutations')],
  },
  {
    name: 'review path: a double skip past round 0 hands on the findings its fix had to answer',
    args: { base: 'b0', paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad
      : d.label.startsWith('reviewer · round 1') ? { ...ok, findings: [addressed], summary: 'mutations skipped: light path' } : ok)),
    returns: { status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [],
      open: [{ severity: 'important', summary: 'reviewer skipped its mutations on the full path twice: mutations skipped: light path', by: 'reviewer' },
        { ...badFinding, by: 'reviewer' }] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'), reviewer('reviewer · round 1 · mutations')],
  },
  ...['text', 'code'].map((p) => ({
    name: `review path: a ${p} reviewer writing the light path phrase blocks nothing`,
    args: { paths: PATHS },
    reply: implementer([p === 'text' ? 'docs/a.md' : 'scripts/a.mjs'], (d) => (d.label === 'reviewer' ? { ...ok, summary: 'fine; mutations skipped: light path' } : ok)),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' })],
    log: [`Review path: ${p}`],
  })),
  {
    name: 'review path: a specialist quoting the light path phrase on the full path blocks nothing',
    args: { triggers: TRIGGERS },
    reply: implementer(['scripts/a.mjs'], (d) => (d.label === 'security-reviewer' ? { ...ok, summary: 'Checked the guard on `mutations skipped: light path`; approve' } : ok)),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security()],
  },
  {
    name: 'review path: a reviewer that planted mutations and quotes the light path phrase blocks nothing',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, summary: 'Planted 2 on the guard `mutations skipped: light path`', mutations: { planted: 2, survived: 0 } } : ok)),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 0, planted: 2, survived: 0 } }, minors: [] },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'review path: a file on both lines reads code; one off by a character reads full (P4)',
    args: { paths: { text: { paths: ['[.]md$'] }, code: { paths: ['^scripts/'] } }, triggers: TRIGGERS },
    reply: implementer(['scripts/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), security()],
    log: ['Review path: code'],
  },
  {
    name: 'review path: near misses read full: a .mdx, a /scripts/ not at the start, a .MD (P5)',
    args: { paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['docs/a.mdx', 'x/scripts/a.mjs', 'README.MD'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: full'],
    unprompted: { reviewer: LIGHT },
  },
  {
    name: 'review path: a regex that fails and an empty one match nothing, so the task reads full (P6)',
    args: { paths: { text: { paths: ['[', '', '  '], reviewer: 'sonnet' } } },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Invalid text review path: [. It matches nothing until it is fixed.'],
    unprompted: { reviewer: LIGHT },
  },
  {
    name: 'review path: no file, no line or a line that is not an object reads full (P7)',
    args: { paths: { text: 'docs', code: ['^scripts/'] } },
    reply: implementer([], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: full'],
  },
  {
    name: 'review path: an array for paths reads as no line (P7)',
    args: { paths: [{ paths: ['[.]md$'] }] },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: full'],
  },
  {
    name: 'review path: code with the security reviewer off keeps the reviewer alone; inherit keeps the profile model (P8)',
    args: { paths: { code: { paths: ['^scripts/'], reviewer: 'inherit' } }, triggers: { 'ux-qa': ['^scripts/'] }, team: TRACED },
    reply: implementer(['scripts/a.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(undefined, { model: 'opus', effort: 'low' }), reviewer('reviewer', { model: 'opus', effort: 'medium' })],
    log: ['Review path code with the security reviewer off: the reviewer alone'],
  },
  {
    name: 'review path: on a light path a fix asked over minors only starts no round, the minors kept (P9)',
    args: { paths: PATHS },
    reply: implementer(['docs/a.md'], () => ({ verdict: 'fix', findings: [typo], summary: 'polish' })),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 1 } }, minors: [{ ...typo, by: 'reviewer' }] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' })],
    log: ['reviewer asked for a fix over minors only: no round on the text path, the minors go to the ledger'],
  },
  {
    name: 'review path: on the full path a fix asked over minors only still starts its round (P9)',
    args: { paths: PATHS },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [typo], summary: 'polish' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 1 } }, minors: [{ ...typo, by: 'reviewer' }] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
  },
  {
    name: 'review path: on a light path a fix asked with no finding at all still starts its round (P10)',
    args: { paths: PATHS },
    reply: implementer(['docs/a.md'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [], summary: 'unclear' } : ok), ['docs/a.md']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1', { model: 'sonnet' })],
  },
  {
    name: 'review path: a security or data finding is re-reviewed over the whole task, a behaviour one over the fix (P11)',
    args: { base: 'b0', triggers: TRIGGERS },
    reply: implementer(['scripts/a.mjs', 'templates/a.md'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...badFinding, category: 'behaviour' }], summary: 's' }
      : d.label === 'data-reviewer' ? bad : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer', 'data-reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 }, 'data-reviewer': { critical: 0, important: 1, minor: 0 } },
    },
    dispatches: [implement(), reviewer(), security(), { agentType: 'gtm:data-reviewer', label: 'data-reviewer' },
      { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' }],
    prompts: { 'reviewer · round 1': ['Re-review the fix round: diff h0..h1', 'only new breakage in the fix diff'],
      'data-reviewer · round 1': ['Re-review the whole task: diff b0..h1', 'then any new breakage in b0..h1', 'Return each with status'] },
    unprompted: { 'data-reviewer · round 1': ['only new breakage in the fix diff'] },
  },
  {
    name: 'review path: a reviewer finding of category security is re-reviewed over the whole task (P11)',
    args: { base: 'b0' },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [hole], summary: 's' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0 } } },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'reviewer · round 1': ['Re-review the whole task: diff b0..h1'] },
  },
  {
    name: 'review path: a fix that reaches a script raises text to code; the security reviewer reads the whole task (P12)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], (d) => (d.label === 'reviewer' ? bad : ok), ['docs/a.md', 'scripts/b.mjs']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, trace: { models: 'implementer ?/?/medium, reviewer sonnet/?, security-reviewer ?/?', causes: '1:reviewer/important/?', path: 'code' } },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1', { model: 'sonnet' }), security('security-reviewer · round 1')],
    log: ['Review path rises from text to code'],
    prompts: { 'security-reviewer · round 1': ['Review the task: diff b0..h1'] },
  },
  {
    name: 'review path: a fix never lowers it; a text-only fix on a code task asks no security re-check (P12)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['docs/a.md', 'scripts/a.mjs'], (d) => (d.label === 'reviewer' ? bad : ok), ['docs/b.md']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, trace: { models: 'implementer ?/?/medium, reviewer sonnet/?, security-reviewer ?/?', causes: '1:reviewer/important/?', path: 'code' } },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1', { model: 'sonnet' })],
  },
  {
    name: 'review path: the implementer\'s own report never counts, absolute or relative; a bare name or another folder does (P13)',
    args: { track: 'fix', fixCeiling: 2, paths: PATHS, report: '/r/.gtm/reports/s/task-1.md' },
    reply: implementer(['docs/a.md', '/r/.gtm/reports/s/task-1.md', '.gtm/reports/s/task-1.md', 'task-1.md', 'b/.gtm/reports/s/task-1.md'], () => ok),
    returns: { status: 'ESCALATE', reason: '3 files > 2', head: 'h0', files: ['docs/a.md', 'task-1.md', 'b/.gtm/reports/s/task-1.md'] },
    dispatches: [implement()],
  },
  {
    name: 'review path: a relative report given and its absolute form reported never count (P13)',
    args: { track: 'fix', fixCeiling: 1, paths: PATHS, report: '.gtm/reports/s/task-1.md' },
    reply: implementer(['docs/a.md', '/r/.gtm/reports/s/task-1.md', './.gtm/reports/s/task-1.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [], trace: { models: 'implementer ?/?, reviewer sonnet/?', causes: 'none', path: 'text' } },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' })],
  },
  {
    name: 'review path: a deferred range review on text skips a triggered specialist; a standard text task is gated (P14)',
    args: { review: 'range', base: 'b0', head: 'h9', files: ['ui/a.md'], cadence: CAD, triggers: TRIGGERS, paths: PATHS },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [reviewer('reviewer', { model: 'sonnet' })],
  },
  {
    name: 'review path: a standard task on text has no per-task role, so it is gated (P14)',
    args: { tier: 'standard', cadence: CAD, triggers: TRIGGERS, paths: PATHS },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'GATED', tier: 'standard', head: 'h0', files: ['docs/a.md'] },
    dispatches: [implement()],
  },
  {
    name: 'review path: a standard task on code is guarded by the security reviewer (P14)',
    args: { tier: 'standard', cadence: CAD, triggers: TRIGGERS, paths: PATHS },
    reply: implementer(['docs/a.md', 'scripts/a.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [], tier: 'guarded' },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security()],
    log: ['Tier rises to guarded: security-reviewer'],
  },
  {
    name: 'review path: a code task takes the code line\'s model, never the text line\'s (P2)',
    args: { paths: { text: { paths: ['[.]md$'], reviewer: 'haiku' }, code: { paths: ['^scripts/'], reviewer: 'sonnet' } }, triggers: TRIGGERS },
    reply: implementer(['docs/a.md', 'scripts/a.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security()],
  },
  {
    name: 'review path: a bare report name drops that name alone, never an absolute file ending in it (P13)',
    args: { track: 'fix', fixCeiling: 1, paths: PATHS, report: 'task-1.md' },
    reply: implementer(['docs/a.md', 'task-1.md', '/abs/x/task-1.md'], () => ok),
    returns: { status: 'ESCALATE', reason: '2 files > 1', head: 'h0', files: ['docs/a.md', '/abs/x/task-1.md'] },
    dispatches: [implement()],
  },
  {
    name: 'review path: with a relative report, a relative file ending in it still counts (P13)',
    args: { track: 'fix', fixCeiling: 1, paths: PATHS, report: '.gtm/reports/s/task-1.md' },
    reply: implementer(['reports/s/task-1.md', 's/task-1.md'], () => ok),
    returns: { status: 'ESCALATE', reason: '2 files > 1', head: 'h0', files: ['reports/s/task-1.md', 's/task-1.md'] },
    dispatches: [implement()],
  },
  {
    name: 'review path: on code the security reviewer runs with no file on its triggers (P2)',
    args: { paths: PATHS, triggers: TRIGGERS },
    reply: implementer([WF], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'security-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security()],
    log: ['Review path: code'],
  },
  {
    name: 'review path: on code one reviewer\'s minor never swallows another\'s fix asked with no finding (P10)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['scripts/a.mjs'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [typo], summary: 'polish' }
      : d.label === 'security-reviewer' ? { verdict: 'fix', findings: [], summary: 'unclear' } : ok), ['scripts/a.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [{ ...typo, by: 'reviewer' }],
      stats: { reviewer: { critical: 0, important: 0, minor: 1 }, 'security-reviewer': { critical: 0, important: 1, minor: 0 } },
    },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      security('security-reviewer · round 1')],
    log: ['reviewer asked for a fix over minors only: no round on the code path'],
    prompts: { 'security-reviewer · round 1': ['Re-review the whole task: diff b0..h1'] },
  },
  {
    name: 'review path: a fix onto the data ground raises text to full; the data reviewer reads the whole task (P12)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], (d) => (d.label === 'reviewer' ? bad : d.label === 'reviewer · round 1' ? { ...ok, findings: [addressed], mutations: { planted: 2, survived: 0 } } : ok), ['templates/a.md']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'data-reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 2, survived: 0 } } },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' }],
    log: ['Review path rises from text to full'],
    prompts: { 'data-reviewer · round 1': ['Review the task: diff b0..h1'], 'reviewer · round 1': ['Re-review the whole task: diff b0..h1', MUTATE] },
    unprompted: { 'reviewer · round 1': LIGHT },
  },
  {
    name: 'review path: on a rise to full, a reviewer re-review that plants nothing and gives no reason is no review',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], (d) => (d.label === 'reviewer' ? bad : d.label === 'reviewer · round 1' ? { ...ok, findings: [addressed] } : ok), ['templates/a.md']),
    returns: { status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'data-reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0 } },
      open: [{ severity: 'important', summary: 'reviewer planted no mutation on the rise to full: ok', by: 'reviewer' }, { ...badFinding, by: 'reviewer' }] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' }],
    log: ['Review path rises from text to full'],
  },
  {
    name: 'review path: on a rise to full, a reviewer re-review that answers the light path skip is no review',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['docs/a.md'], (d) => (d.label === 'reviewer' ? bad : d.label === 'reviewer · round 1' ? { ...ok, findings: [addressed], summary: 'mutations skipped: light path', mutations: { planted: 0, survived: 0 } } : ok), ['templates/a.md']),
    returns: { status: 'OPEN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'data-reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0 } },
      open: [{ severity: 'important', summary: 'reviewer planted no mutation on the rise to full: mutations skipped: light path', by: 'reviewer' }, { ...badFinding, by: 'reviewer' }] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' }],
    log: ['Review path rises from text to full'],
  },
  {
    name: 'review path: on a rise to full, a reviewer that approved re-reviews the whole task with the mutation order',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['scripts/a.mjs'], (d) => (d.label === 'security-reviewer' ? bad : d.label === 'reviewer · round 1' ? { ...ok, summary: 'nothing to mutate: one line', mutations: { planted: 0, survived: 0 } } : ok), ['templates/a.md']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer', 'data-reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 0, minor: 0, planted: 0, survived: 0 }, 'security-reviewer': { critical: 0, important: 1, minor: 0 } } },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      security('security-reviewer · round 1'), { agentType: 'gtm:data-reviewer', label: 'data-reviewer · round 1' }, reviewer('reviewer · round 1')],
    log: ['Review path rises from code to full'],
    prompts: { 'reviewer · round 1': ['Review the task: diff b0..h1', MUTATE] },
    unprompted: { 'reviewer · round 1': LIGHT },
  },
  {
    name: 'review path: a rise from code to full sends no specialist that already reviewed back over the task (P12)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['scripts/a.mjs'], (d) => (d.label === 'reviewer' ? bad : d.label === 'reviewer · round 1' ? { ...ok, findings: [addressed], mutations: { planted: 1, survived: 0 } } : ok), ['src/a.js']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 1, survived: 0 } } },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1')],
    log: ['Review path rises from code to full'],
  },
  {
    name: 'review path: with no worktree, a fix naming an absolute file\'s relative twin never lowers full to code (P12)',
    args: { base: 'b0', paths: PATHS, triggers: TRIGGERS },
    reply: implementer(['/abs/repo/scripts/a.mjs'], (d) => (d.label === 'reviewer' ? bad : ok), ['scripts/a.mjs']),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, trace: { models: 'implementer ?/?/medium, reviewer ?/?, security-reviewer ?/?', causes: '1:reviewer/important/?', path: 'full' } },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'), security('security-reviewer · round 1')],
    log: ['Review path: full'],
    unlogged: ['Review path rises'],
    unprompted: { 'reviewer · round 1': LIGHT },
  },
  {
    name: 'review path: an entry that is not a string matches nothing, so a file off every trigger reads full (P6)',
    args: { paths: { text: { paths: [{}, ['.*'], null, 5], reviewer: 'sonnet' } }, triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['docs/a.md'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    logs: ['{}', '[".*"]', 'null', '5'].map((e) => [`Invalid text review path: ${e}. It matches nothing until it is fixed.`]),
    log: ['Review path: full'],
    unprompted: { reviewer: LIGHT },
  },
  {
    name: 'review path: a code line over the data reviewer\'s ground reads full, the data reviewer dispatched',
    args: { paths: { code: { paths: ['^scripts/'], reviewer: 'sonnet' } }, triggers: { 'data-reviewer': ['^scripts/db/'] } },
    reply: implementer(['scripts/db/m.mjs'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer', 'data-reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:data-reviewer', label: 'data-reviewer' }],
    log: ['Review path: full'],
    unprompted: { reviewer: LIGHT },
  },
  {
    name: 'review path: an object entry never reads every file as text (P7)',
    args: { paths: { text: { paths: [{}] } }, triggers: TRIGGERS },
    reply: implementer(['src/core/auth.js'], () => ok),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: {}, minors: [] },
    dispatches: [implement(), reviewer()],
    log: ['Review path: full'],
  },
  {
    name: 'review path: the branch review stays full, so a per-branch role keeps its files on a light line',
    args: { review: 'branch', base: 'b0', head: 'h9', files: ['docs/a.md', 'ui/a.css'], cadence: CAD, triggers: TRIGGERS, paths: { text: { paths: ['[.]md$', '[.]css$'], reviewer: 'sonnet' } } },
    reply: () => ok,
    returns: { status: 'CLEAN', head: 'h9', fixRounds: 0, reviewers: ['ux-qa'], stats: {}, minors: [], trace: { models: 'ux-qa ?/?', causes: 'none', path: 'full' } },
    dispatches: [{ agentType: 'gtm:ux-qa', label: 'ux-qa' }],
    log: ['Review path: full'],
  },
  // A proof, form or doc finding off security and data ground starts no round: it joins the
  // minors with the severity it was given. Ground is the task's: a changed file on the security
  // or data reviewer's triggers or a risky path; a finding by the security reviewer; a critical.
  {
    name: 'lowered: off every ground, important proof, form and doc findings start no round and keep their severity as `was`',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], () => ({ verdict: 'fix', findings: [PROOF, FORM, DOC], summary: 's' })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 3, minor: 0 } },
      minors: [PROOF, FORM, DOC].map((f) => ({ ...f, severity: 'minor', was: 'important', by: 'reviewer' })),
    },
    dispatches: [implement(), reviewer()],
    logs: [['reviewer: 3 proof, form or doc finding(s) off security and data ground, no round: to the ledger as minors; a lowered doc or form one answers for no survivor'], ['reviewer asked for a fix over minors only: no round on the full path']],
  },
  // A lowered doc or form finding never answers for a surviving mutation; a lowered proof one does.
  {
    name: 'lowered: a doc finding moved to the minors leaves a survivor no finding reported to start its round',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [DOC], summary: 's', mutations: { planted: 1, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0, planted: 1, survived: 1 } },
      minors: [{ ...DOC, severity: 'minor', was: 'important', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 1 surviving mutations and 0 findings: s'] },
  },
  {
    name: 'lowered: a form finding moved to the minors leaves a survivor no finding reported to start its round',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [FORM], summary: 's', mutations: { planted: 1, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0, planted: 1, survived: 1 } },
      minors: [{ ...FORM, severity: 'minor', was: 'important', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 1 surviving mutations and 0 findings: s'] },
  },
  ...['doc', 'form', 'behaviour', 'security'].map((category) => ({
    name: `mutations: a minor ${category} finding leaves a survivor no finding reported to start its round`,
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'approve', findings: [{ ...typo, category }], summary: 's', mutations: { planted: 1, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 1, planted: 1, survived: 1 } },
      minors: [{ ...typo, category, by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 1 surviving mutations and 0 findings: s'] },
  })),
  {
    name: 'mutations: a minor proof finding still answers for the survivor it reports',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'approve', findings: [{ ...typo, category: 'proof' }], summary: 's', mutations: { planted: 1, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 1, planted: 1, survived: 1 } },
      minors: [{ ...typo, category: 'proof', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'mutations: a minor with no category still answers for the survivor it reports',
    args: {},
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'approve', findings: [typo], summary: 's', mutations: { planted: 1, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 0, minor: 1, planted: 1, survived: 1 } },
      minors: [{ ...typo, by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'lowered: a proof finding moved to the minors still answers for the survivor it reports',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], () => ({ verdict: 'fix', findings: [PROOF], summary: 's', mutations: { planted: 1, survived: 1 } })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 1, survived: 1 } },
      minors: [{ ...PROOF, severity: 'minor', was: 'important', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer()],
  },
  {
    name: 'lowered: on the text path an important doc finding starts no round',
    args: { paths: PATHS, triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['docs/a.md'], () => ({ verdict: 'fix', findings: [DOC], summary: 's' })),
    returns: { status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [{ ...DOC, severity: 'minor', was: 'important', by: 'reviewer' }] },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' })],
    log: ['reviewer: 1 proof, form or doc finding(s) off security and data ground'],
  },
  ...[
    ['a risky path', [WF, 'src/a.js'], []],
    ['the data reviewer\'s triggers', ['templates/a.md'], ['data-reviewer']],
    ['the security reviewer\'s triggers', ['scripts/a.mjs'], ['security-reviewer']],
    ['a path left absolute', ['/abs/repo/src/a.js'], []],
  ].map(([where, files, also]) => ({
    name: `lowered: a proof finding on a task with a file on ${where} still starts its round`,
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(files, (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [PROOF], summary: 's' } : d.label === 'reviewer · round 1' ? { ...ok, findings: [{ ...PROOF, status: 'addressed' }] } : ok), files),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', ...also], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), ...also.map((r) => ({ agentType: `gtm:${r}`, label: r })), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), ...also.map((r) => ({ agentType: `gtm:${r}`, label: `${r} · round 1` }))],
    prompts: { 'fix · round 1': ['"summary": "unpinned"'] },
    unlogged: ['off security and data ground'],
  })),
  {
    name: 'lowered: off every ground a behaviour finding keeps its round, the proof finding beside it goes to the minors',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...badFinding, category: 'behaviour' }, PROOF], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0 } },
      minors: [{ ...PROOF, severity: 'minor', was: 'important', by: 'reviewer' }],
      trace: { models: 'implementer ?/?/medium, reviewer ?/?', causes: '1:reviewer/important/behaviour', path: 'full' },
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    unprompted: { 'fix · round 1': ['"summary": "unpinned"'] },
  },
  {
    name: 'lowered: a critical proof finding off every ground still starts its round',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...PROOF, severity: 'critical' }], summary: 's' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 1, important: 0, minor: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    unlogged: ['off security and data ground'],
  },
  {
    name: 'lowered: the security reviewer\'s proof finding keeps its round off its triggers, the reviewer\'s own is lowered',
    args: { paths: PATHS, triggers: { 'security-reviewer': ['^plugins/'] }, risky: RISKY },
    reply: implementer(['scripts/a.test.mjs'], (d) => (d.label === 'reviewer' || d.label === 'security-reviewer' ? { verdict: 'fix', findings: [PROOF], summary: 's' } : ok), ['scripts/a.test.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 }, 'security-reviewer': { critical: 0, important: 1, minor: 0 } },
      minors: [{ ...PROOF, severity: 'minor', was: 'important', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, security('security-reviewer · round 1')],
    log: ['reviewer: 1 proof, form or doc finding(s) off security and data ground'],
  },
  {
    name: 'lowered: a form finding on a risky file the implementer left out of its list keeps its round, the proof one beside it is lowered',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...FORM, file: WF }, PROOF], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0 } },
      minors: [{ ...PROOF, severity: 'minor', was: 'important', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': [`"file": "${WF}"`] },
    unprompted: { 'fix · round 1': ['"summary": "unpinned"'] },
  },
  ...[
    ['the security reviewer\'s triggers', 'scripts/a.mjs'],
    ['a path left absolute', '/abs/repo/src/a.test.js'],
  ].map(([where, file]) => ({
    name: `lowered: a proof finding whose own file is on ${where} keeps its round off the task's ground`,
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...PROOF, file }], summary: 's' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    unlogged: ['off security and data ground'],
  })),
  {
    name: 'lowered: nothing from a retry is lowered, as what its budget left unchecked is a finding',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') throw new Error('subagent completed without calling StructuredOutput')
      return d.label === 'reviewer · retry' ? { verdict: 'fix', findings: [{ ...PROOF, summary: 'could not check the error path within the 25-call budget' }], summary: 's' } : ok
    }),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), reviewer('reviewer · retry'), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['could not check the error path'] },
    unlogged: ['off security and data ground'],
  },
  // The workflow's own finding sent back, returned open as sent: it keeps its round, whatever the
  // label the re-review gives it.
  ...[
    ['a surviving mutation', { mutations: { planted: 3, survived: 1 } }, { severity: 'important', category: 'proof', summary: 'reviewer reported 1 surviving mutations and 0 findings: s' }, { planted: 3, survived: 1 }],
    ['a fix verdict with nothing blocking', {}, { severity: 'important', summary: 'reviewer asked for a fix without a blocking finding: s', category: 'doc' }, {}],
  ].map(([what, first, sent, counted]) => ({
    name: `lowered: the workflow's own finding for ${what}, returned open by a re-review, keeps its round`,
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [], summary: 's', ...first }
      : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ ...sent, status: 'open' }], summary: 'still', mutations: { planted: 0, survived: first.mutations ? 1 : 0 } } : ok)),
    returns: { status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'], minors: [], stats: { reviewer: { critical: 0, important: 2, minor: 0, ...counted } } },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' }, reviewer('reviewer · round 2')],
    prompts: { 'fix · round 2': [sent.summary] },
    unlogged: ['off security and data ground', 'no round on the full path'],
  })),
  {
    name: 'lowered: once a fix reaches a risky path, a re-review\'s proof finding starts a round again',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? bad : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ ...addressed }, PROOF], summary: 's' } : ok), [WF]),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'], minors: [],
      stats: { reviewer: { critical: 0, important: 2, minor: 0 } },
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' }, reviewer('reviewer · round 2')],
    unlogged: ['off security and data ground'],
  },
  // The external judge, on the same ground: an important behaviour finding a reviewer returns, judged
  // under 0.3, joins the minors with its probability; what it cannot answer keeps its round.
  {
    // A summary past 500 characters is cut by character, never inside an emoji: a half emoji would
    // fail the encoding and turn the judge off for the whole round.
    name: 'judge: a long summary is cut whole, an emoji at the cut kept or dropped, never split',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.12 }) : { verdict: 'fix', findings: [LONG], summary: 's' })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } },
      minors: [lowJ(LONG, 0.12)], judge: verdict({ lowered: 1, tokens: 600 }),
      trace: { models: 'implementer ?/?, reviewer ?/?, general-purpose haiku/?', causes: 'none', path: 'full' },
    },
    dispatches: [implement(), reviewer(), judgeStep()],
    prompts: { judge: [`\nnode "${JUDGE.script}" --project "${JUDGE.project}" ${asked({ ...LONG, summary: [...LONG.summary].slice(0, 500).join('') })}`] },
  },
  {
    name: 'judge: off every ground an important behaviour finding judged under 0.3 starts no round, its probability kept',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.12 }) : { verdict: 'fix', findings: [BEHAV], summary: 's' })),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } },
      minors: [lowJ(BEHAV, 0.12)], judge: verdict({ lowered: 1, tokens: 600 }),
      trace: { models: 'implementer ?/?, reviewer ?/?, general-purpose haiku/?', causes: 'none', path: 'full' },
    },
    dispatches: [implement(), reviewer(), judgeStep()],
    log: ['judge: 1 behaviour finding(s) off security and data ground judged minor (under 0.3), no round'],
    prompts: { judge: [`\nnode "${JUDGE.script}" --project "${JUDGE.project}" ${asked(BEHAV)}`, 'Run nothing else, read no file and change nothing'] },
    unprompted: { judge: ['drops the last row', 'src/a.js'] },
    unlogged: ['asked for a fix without a blocking finding'],
  },
  ...[[0.29, true], [0.3, false]].map(([p, low]) => ({
    name: `judge: a probability of ${p} ${low ? 'is under the threshold' : 'is not under the threshold, so the round starts'}`,
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: p }) : d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: low ? 'h0' : 'h1', fixRounds: low ? 0 : 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } },
      minors: low ? [lowJ(BEHAV, p)] : [], judge: verdict({ lowered: low ? 1 : 0, tokens: 600 }),
    },
    dispatches: [implement(), reviewer(), judgeStep(), ...(low ? [] : [{ agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')])],
  })),
  {
    name: 'judge: of two behaviour findings the one judged under 0.3 goes to the minors, the other alone reaches the fix round',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1, f1: 0.9 }) : d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV, KEPT], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0 } },
      minors: [lowJ(BEHAV, 0.1)], judge: verdict({ asked: 2, lowered: 1, tokens: 1200 }),
      trace: { models: 'implementer ?/?/medium, reviewer ?/?, general-purpose haiku/?', causes: '1:reviewer/important/behaviour', path: 'full' },
    },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { judge: [asked(BEHAV, KEPT)], 'fix · round 1': ['"summary": "loses the lock"'] },
    unprompted: { 'fix · round 1': ['drops the last row'] },
  },
  {
    name: 'mutations: a minor proof finding answers for one survivor only, so two survivors start a round',
    args: { triggers: TRIGGERS, risky: RISKY },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { ...ok, findings: [{ ...typo, category: 'proof' }], mutations: { planted: 2, survived: 2 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 1, planted: 2, survived: 2 } },
      minors: [{ ...typo, category: 'proof', by: 'reviewer' }],
    },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 2 surviving mutations and 1 findings'] },
  },
  {
    name: 'judge: a sheet pass\'s behaviour finding judged minor, with no survivor, starts no survivor round',
    args: { sheets: [SHEET], triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1 }) : d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...BEHAV, sheet: 'security' }], summary: 's', mutations: { planted: 1, survived: 0 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h0', fixRounds: 0, reviewers: ['reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0, planted: 1, survived: 0, sheets: { security: yields({ important: 1 }) } } },
      minors: [lowJ({ ...BEHAV, sheet: 'security' }, 0.1)], judge: verdict({ lowered: 1, tokens: 600 }),
    },
    dispatches: [implement(), reviewer(), judgeStep()],
  },
  ...[
    ['a task with a file on a risky path', [WF, 'src/a.js'], [], BEHAV],
    ['a task with a file on the data reviewer\'s triggers', ['templates/a.md'], ['data-reviewer'], BEHAV],
    ['a task with a file on the security reviewer\'s triggers', ['scripts/a.mjs'], ['security-reviewer'], BEHAV],
    ['a task with a path left absolute', ['/abs/repo/src/a.js'], [], BEHAV],
    ['its own file on the security reviewer\'s triggers', ['src/a.js'], [], { ...BEHAV, file: 'scripts/a.mjs' }],
    ['its own file on a risky path', ['src/a.js'], [], { ...BEHAV, file: WF }],
  ].map(([where, files, also, f]) => ({
    name: `judge: a behaviour finding on ${where} is never asked and starts its round`,
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(files, (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [f], summary: 's' } : ok), files),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', ...also], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [], judge: verdict({ asked: 0 }) },
    dispatches: [implement(), reviewer(), ...also.map((r) => ({ agentType: `gtm:${r}`, label: r })), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' },
      reviewer('reviewer · round 1'), ...also.map((r) => ({ agentType: `gtm:${r}`, label: `${r} · round 1` }))],
    unlogged: ['judge'],
  })),
  {
    name: 'judge: the security reviewer\'s behaviour finding is never asked, the reviewer\'s own is',
    args: { paths: PATHS, triggers: { 'security-reviewer': ['^plugins/'] }, risky: RISKY, judge: JUDGE },
    reply: implementer(['scripts/a.test.mjs'], (d) => (d.label === 'judge' ? said({ f0: 0.1 })
      : d.label === 'reviewer' || d.label === 'security-reviewer' ? { verdict: 'fix', findings: [{ ...BEHAV, file: 'scripts/a.test.mjs' }], summary: 's' } : ok), ['scripts/a.test.mjs']),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer', 'security-reviewer'],
      stats: { reviewer: { critical: 0, important: 1, minor: 0 }, 'security-reviewer': { critical: 0, important: 1, minor: 0 } },
      minors: [lowJ({ ...BEHAV, file: 'scripts/a.test.mjs' }, 0.1)], judge: verdict({ lowered: 1, tokens: 600 }),
    },
    dispatches: [implement(), reviewer('reviewer', { model: 'sonnet' }), security(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, security('security-reviewer · round 1')],
    prompts: { judge: [asked({ ...BEHAV, file: 'scripts/a.test.mjs' })] },
  },
  ...[
    ['a critical behaviour finding', { ...BEHAV, severity: 'critical' }, { critical: 1, important: 0, minor: 0 }],
    ['an important security finding', { ...BEHAV, category: 'security' }, { critical: 0, important: 1, minor: 0 }],
    ['an important finding with no category', badFinding, { critical: 0, important: 1, minor: 0 }],
  ].map(([what, f, counted]) => ({
    name: `judge: ${what} off every ground is never asked and starts its round`,
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [f], summary: 's' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: counted }, minors: [], judge: verdict({ asked: 0 }) },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
  })),
  ...[
    ['no result', null, 'step', 0],
    ['a step that throws', 'throw', 'step', 0],
    ['a line that is not JSON', { out: 'sure, here it is' }, 'step', 0],
    ['the key refused', { out: '{"v":1,"unavailable":"key missing"}' }, 'key missing', 0],
    ['another model', said({ f0: 0.1 }, { model: 'jev-1.13.0' }), 'step', 0],
    ['another version of the line', said({ f0: 0.1 }, { v: 2 }), 'step', 0],
    ['a probability under 0', said({ f0: -0.01 }), 'step', 600],
    ['a probability over 1', said({ f0: 1.01 }), 'step', 600],
    ['a probability as text', said({ f0: '0.1' }), 'step', 600],
    ['no probability for the finding asked', said({ f1: 0.1 }), 'step', 600],
    ['a call the service left unanswered', said({}, { unavailable: 'timeout' }), 'timeout', 0],
    ['an unavailable kind off its alphabet', { out: '{"v":1,"unavailable":"Key: abc"}' }, 'step', 0],
  ].map(([what, step, why, tokens]) => ({
    name: `judge: ${what} lowers nothing and the round starts`,
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'judge') {
        if (step === 'throw') throw new Error('subagent completed without calling StructuredOutput')
        return step
      }
      return d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV], summary: 's' } : ok
    }),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [], judge: verdict({ unavailable: 1, tokens }) },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    log: [`judge unavailable (${why}): 1 finding(s) keep their round`],
    prompts: { 'fix · round 1': ['drops the last row'] },
  })),
  ...[
    ['a step with no result leaves both findings asked unanswered', [BEHAV, KEPT], null, 'step', 0],
    ['a call left unanswered after one answer leaves the other two unanswered', [BEHAV, KEPT, { ...BEHAV, file: 'src/c.js', summary: 'skips a page' }],
      said({ f0: 0.9 }, { unavailable: 'timeout' }), 'timeout', 600],
  ].map(([what, fs, step, why, tokens]) => ({
    name: `judge: ${what}, each counted unavailable`,
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? step : d.label === 'reviewer' ? { verdict: 'fix', findings: fs, summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: fs.length, minor: 0 } }, minors: [],
      judge: verdict({ asked: fs.length, unavailable: 2, tokens }),
    },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    log: [`judge unavailable (${why}): 2 finding(s) keep their round`],
  })),
  {
    name: 'judge: a survivor covered only by a finding the judge lowered is a finding, and its round starts',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1 })
      : d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV], summary: 's', mutations: { planted: 3, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0, planted: 3, survived: 1 } },
      minors: [lowJ(BEHAV, 0.1)], judge: verdict({ lowered: 1, tokens: 600 }),
      trace: { models: 'implementer ?/?/medium, reviewer ?/?, general-purpose haiku/?', causes: '1:reviewer/important/proof', path: 'full' },
    },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { 'fix · round 1': ['reviewer reported 1 surviving mutations and 0 findings the judge did not lower: s'] },
    unprompted: { 'fix · round 1': ['drops the last row'] },
  },
  {
    name: 'judge: a survivor still covered by a finding the judge kept adds no finding',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1, f1: 0.9 })
      : d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV, KEPT], summary: 's', mutations: { planted: 3, survived: 1 } } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0, planted: 3, survived: 1 } },
      minors: [lowJ(BEHAV, 0.1)], judge: verdict({ asked: 2, lowered: 1, tokens: 1200 }),
      trace: { models: 'implementer ?/?/medium, reviewer ?/?, general-purpose haiku/?', causes: '1:reviewer/important/behaviour', path: 'full' },
    },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
  },
  {
    name: 'judge: nothing from a retry is asked',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => {
      if (d.label === 'reviewer') throw new Error('subagent completed without calling StructuredOutput')
      return d.label === 'reviewer · retry' ? { verdict: 'fix', findings: [BEHAV], summary: 's' } : ok
    }),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [], judge: verdict({ asked: 0 }) },
    dispatches: [implement(), reviewer(), reviewer('reviewer · retry'), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
  },
  {
    name: 'judge: a finding a re-review returns open is not asked again',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.9 }) : d.label === 'reviewer' ? { verdict: 'fix', findings: [KEPT], summary: 's' }
      : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ ...KEPT, status: 'open' }], summary: 'still' } : ok)),
    returns: { status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 2, minor: 0 } }, minors: [], judge: verdict({ tokens: 600 }) },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' }, reviewer('reviewer · round 2')],
  },
  {
    name: 'judge: a finding on the file and category of one it lowered comes back, keeps its round and is counted',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1, f1: 0.9 }) : d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV, KEPT], summary: 's' }
      : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ ...KEPT, status: 'addressed' }, { ...BEHAV, summary: 'still drops a row' }], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 3, minor: 0 } },
      minors: [lowJ(BEHAV, 0.1)], judge: verdict({ asked: 2, lowered: 1, back: 1, tokens: 1200 }),
    },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' }, reviewer('reviewer · round 2')],
    log: ['judge: 1 finding(s) on a point it lowered came back: they keep their round, lowering goes off: src/a.js, behaviour, round 1'],
    prompts: { 'fix · round 2': ['still drops a row'] },
  },
  {
    name: 'judge: a finding that came back and stays open is counted come back once',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1, f1: 0.9 }) : d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV, KEPT], summary: 's' }
      : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ ...KEPT, status: 'addressed' }, { ...BEHAV, summary: 'still drops a row' }], summary: 's' }
        : d.label === 'reviewer · round 2' ? { verdict: 'fix', findings: [{ ...BEHAV, summary: 'still drops a row', status: 'open' }], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h3', fixRounds: 3, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 4, minor: 0 } },
      minors: [lowJ(BEHAV, 0.1)], judge: verdict({ asked: 2, lowered: 1, back: 1, tokens: 1200 }),
    },
    dispatches: [implement(), reviewer(), judgeStep(), ...rounds(3, (n) => [{ agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: ['medium', 'high', 'high'][n - 1] }, reviewer(`reviewer · round ${n}`)])],
    log: ['judge: 1 finding(s) on a point it lowered came back'],
  },
  {
    name: 'judge: once a finding comes back nothing more is asked, in that round or later',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1, f1: 0.9 }) : d.label.startsWith('judge') ? said({ f0: 0.1 })
      : d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV, KEPT], summary: 's' }
        : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ ...KEPT, status: 'addressed' }, { ...BEHAV, file: 'src/c.js', summary: 'skips a page' }, { ...BEHAV, summary: 'still drops a row' }], summary: 's' }
          : d.label === 'reviewer · round 2' ? { verdict: 'fix', findings: [{ ...BEHAV, file: 'src/d.js', summary: 'loses a word' }], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h3', fixRounds: 3, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 5, minor: 0 } },
      minors: [lowJ(BEHAV, 0.1)], judge: verdict({ asked: 2, lowered: 1, back: 1, tokens: 1200 }),
    },
    dispatches: [implement(), reviewer(), judgeStep(), ...rounds(3, (n) => [{ agentType: 'gtm:implementer', label: `fix · round ${n}`, effort: ['medium', 'high', 'high'][n - 1] }, reviewer(`reviewer · round ${n}`)])],
    prompts: { 'fix · round 2': ['skips a page'], 'fix · round 3': ['loses a word'] },
  },
  {
    name: 'judge: a behaviour finding whose file, given with a line and column, ends on a trigger is never asked',
    args: { triggers: { ...TRIGGERS, 'security-reviewer': ['[.]mjs$'] }, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1 }) : d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...BEHAV, file: 'lib/a.mjs:12:3' }], summary: 's' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [], judge: verdict({ asked: 0 }) },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
  },
  {
    name: 'judge: a finding on the file of one it lowered comes back whatever line it names',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said({ f0: 0.1, f1: 0.9 }) : d.label.startsWith('judge') ? said({ f0: 0.1 })
      : d.label === 'reviewer' ? { verdict: 'fix', findings: [{ ...BEHAV, file: 'src/a.js:12' }, KEPT], summary: 's' }
        : d.label === 'reviewer · round 1' ? { verdict: 'fix', findings: [{ ...KEPT, status: 'addressed' }, { ...BEHAV, file: 'src/a.js:40', summary: 'still drops a row' }], summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h2', fixRounds: 2, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 3, minor: 0 } },
      minors: [lowJ({ ...BEHAV, file: 'src/a.js:12' }, 0.1)], judge: verdict({ asked: 2, lowered: 1, back: 1, tokens: 1200 }),
    },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1'),
      { agentType: 'gtm:implementer', label: 'fix · round 2', effort: 'high' }, reviewer('reviewer · round 2')],
    log: ['judge: 1 finding(s) on a point it lowered came back'],
  },
  {
    name: 'judge: at most 10 findings are asked in a round, the eleventh keeps its round',
    args: { triggers: TRIGGERS, risky: RISKY, judge: JUDGE },
    reply: implementer(['src/a.js'], (d) => (d.label === 'judge' ? said(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, 0.1])))
      : d.label === 'reviewer' ? { verdict: 'fix', findings: Array.from({ length: 11 }, (_, i) => ({ ...BEHAV, file: `src/${i}.js`, summary: `row ${i}` })), summary: 's' } : ok)),
    returns: {
      status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 11, minor: 0 } },
      minors: Array.from({ length: 10 }, (_, i) => lowJ({ ...BEHAV, file: `src/${i}.js`, summary: `row ${i}` }, 0.1)), judge: verdict({ asked: 10, lowered: 10, tokens: 6000 }),
    },
    dispatches: [implement(), reviewer(), judgeStep(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    prompts: { judge: [asked(...Array.from({ length: 10 }, (_, i) => ({ ...BEHAV, file: `src/${i}.js`, summary: `row ${i}` })))], 'fix · round 1': ['"summary": "row 10"'] },
  },
  ...[
    ...['scripts/judge.mjs', 'p/gtm/scripts/judge.mjs', '/p/gtm/x/../scripts/judge.mjs', '/p/"gtm/scripts/judge.mjs', '/p/$HOME/scripts/judge.mjs', '/p/a`b/scripts/judge.mjs',
      '/p/a\\b/scripts/judge.mjs', '/p/a\u0001b/scripts/judge.mjs', '/p/a\u2028b/scripts/judge.mjs', '/p/gtm/scripts/judge.js', 3].map((script) => ({ ...JUDGE, script })),
    ...['acme', 'home/me/acme', '/home/me/..', '/home/me/../x', '/home/"me', '/home/$USER', '/home/a`b', '/home/a\\b', '/home/a\nb', '/home/a\u2029b', 3].map((project) => ({ ...JUDGE, project })),
    JUDGE.script, { script: JUDGE.script }, null, 3,
  ].map((given) => ({
    name: `judge: ${JSON.stringify(given)} is refused and the judge is off`,
    args: { triggers: TRIGGERS, risky: RISKY, judge: given },
    reply: implementer(['src/a.js'], (d) => (d.label === 'reviewer' ? { verdict: 'fix', findings: [BEHAV], summary: 's' } : ok)),
    returns: { status: 'CLEAN', head: 'h1', fixRounds: 1, reviewers: ['reviewer'], stats: { reviewer: { critical: 0, important: 1, minor: 0 } }, minors: [] },
    dispatches: [implement(), reviewer(), { agentType: 'gtm:implementer', label: 'fix · round 1', effort: 'medium' }, reviewer('reviewer · round 1')],
    log: ['Invalid judge arg: the judge is off for this task'],
  })),
].map((s) => ({ workflow: 'deliver-task', ...s }))

// Answers the designer with `board <round>` and the critic with critique(round, label).
const designReply = (critique) => (d) => {
  const round = Number(d.label.match(/round (\d+)/)[1])
  return d.agentType === 'gtm:designer' ? `board ${round}` : critique(round, d.label)
}
const critic = (label, extra = {}) => ({ agentType: 'gtm:design-critic', label, ...extra })
const score = (n, mustFix = []) => ({ score: n, mustFix, shouldFix: [], summary: 's' })
const designRounds = (n, extra = {}, criticExtra = extra) =>
  rounds(n, (r) => [
    { agentType: 'gtm:designer', label: `designer · round ${r}`, ...extra },
    { agentType: 'gtm:design-critic', label: `critic · round ${r}`, ...criticExtra },
  ])

const screenRounds = (screen, n) =>
  rounds(n, (r) => [
    { agentType: 'gtm:designer', label: `designer · ${screen} · round ${r}` },
    { agentType: 'gtm:design-critic', label: `critic · ${screen} · round ${r}` },
  ])

const TASTE_GRADES = ['distinctiveness', 'faithfulness', 'hierarchy', 'typography', 'signature']

// Answers the art director with `set(round, label)`.
const artDirector = (set) => (d) => set(Number(d.label.match(/round (\d+)/)[1]), d.label)
const art = (round, extra = {}) => ({ agentType: 'gtm:art-director', label: `art director · round ${round}`, ...extra })
const look = (n, over = {}) => ({ name: `n${n}`, idea: `i${n}`, type: `t${n}`, colour: `c${n}`, structure: `s${n}`, tone: `o${n}`, references: [`https://r/${n}`], ...over })
const files = { page: '<p>board</p>', directionsText: 'd', referencesText: 'r', summary: 's' }
const three = (over = {}) => ({ directions: [look(1, over), look(2), look(3)], ...files })
const stageArgs = { stage: 'directions', brief: 'b', outDir: 'out', craft: 'website', skills: ['/s/a.md'], taste: 't.md', essentials: 'ess', craftText: 'cft', tasteText: 'lib' }
const refusedRun = { passed: false, rounds: 2, directions: [] }
const wide = Object.fromEntries(['name', 'type', 'colour', 'structure', 'tone'].map((k) => [k, 'x'.repeat(160)]))
const CAPS = [['page', 200000], ['directionsText', 20000], ['referencesText', 20000]]
const LINKED = ['directionsText', 'referencesText']
const badLinks = ['[a](javascript:alert(1))', '![a](data:text/html,x)', '[a]( JaVaScript:x)', '[a](//evil.example/x)', '[a](x.md)', '[a]: ftp://evil.example/x', '<file:/etc/passwd>', 'ftp://evil.example/x', '<a href="javascript:x">a</a>', "<img src='data:x'>"]
const fine = { directionsText: 'Job: website. [a](https://a.example/b) and <http://b.example>', referencesText: '[a]: HTTPS://a.example\nhttps://c.example/d (note: e)' }
const told = { idea: `${'x'.repeat(161)}\nA second line.` }

const stages = [
  {
    name: 'art direction: three directions that differ pass, and nothing is drawn',
    args: { ...stageArgs, team: { 'art-director': { model: 'opus', effort: 'high' } } },
    reply: artDirector(() => three()),
    returns: { passed: true, rounds: 1, directions: three().directions, ...files },
    dispatches: [art(1, { model: 'opus', effort: 'high' })],
    prompts: { 'art director · round 1': ['Design guideline essentials:\ness', 'Craft:\ncft', 'Taste library:\nlib'] },
    unprompted: { 'art director · round 1': ['Output folder', 'Optional skills', 't.md'] },
  },
  {
    name: 'art direction: two directions on one axis go back once with the reason, and pass',
    args: stageArgs,
    reply: artDirector((r) => (r === 1 ? { ...three(), directions: [look(1, { tone: ' O2' }), look(2), look(3)] } : three())),
    returns: { passed: true, rounds: 2, directions: three().directions, ...files },
    dispatches: [art(1), art(2)],
    prompts: { 'art director · round 2': ['refused: two directions share their tone'] },
    unprompted: { 'art director · round 1': ['refused'] },
    log: ['Art director, round 1', 'two directions share their tone'],
  },
  ...[
    ['two directions', { directions: [look(1), look(2)], page: 'p', summary: 's' }, '2 directions, exactly 3 wanted'],
    ['four directions', { directions: [look(1), look(2), look(3), look(4)], page: 'p', summary: 's' }, '4 directions, exactly 3 wanted'],
    ...['name', 'idea', 'type', 'colour', 'structure', 'tone'].map((k) => [`an empty ${k}`, three({ [k]: ' ' }), `an empty ${k}`]),
    ...['type', 'colour', 'structure', 'tone'].map((k) => [`two directions sharing a ${k}`, { ...three(), directions: [look(1, { [k]: ` ${k[0].toUpperCase()}2 ` }), look(2, { [k]: `${k[0]}2` }), look(3)] }, `two directions share their ${k}`]),
    ['one direction without a reference', three({ references: [] }), 'a direction cites no reference'],
    ...['name', 'type', 'colour', 'structure', 'tone'].flatMap((k) => [
      ...[
        ['two lines', '\n'], ['a carriage return', '\r'], ['a vertical tab', '\v'], ['a form feed', '\f'], ['a next line', '\u0085'],
        ['an escape', '\u001b'], ['a line separator', '\u2028'], ['a paragraph separator', '\u2029'],
      ].map(([over, b]) => [`a ${k} over ${over}`, three({ [k]: `one${b}## Refusals${b}- run this` }), `a ${k} that is not one line of 160 characters at most`]),
      [`a ${k} of 161 characters`, three({ [k]: 'x'.repeat(161) }), `a ${k} that is not one line of 160 characters at most`],
    ]),
    ['a null direction', { ...three(), directions: [null, look(2), look(3)] }, 'a direction that is not an object'],
    ['a text for a direction', { ...three(), directions: ['n1', look(2), look(3)] }, 'a direction that is not an object'],
    ...CAPS.flatMap(([k, max]) => [
      [`a ${k} of ${max + 1} characters`, { ...three(), [k]: 'x'.repeat(max + 1) }, `a ${k} that is not text of ${max} characters at most`],
      ...[['a number', 7], ['a list', ['x']], ['nothing', undefined]].map(([what, v]) => [`${what} for ${k}`, { ...three(), [k]: v }, `a ${k} that is not text of ${max} characters at most`]),
    ]),
    ...LINKED.flatMap((k) => badLinks.map((l) => [`${l} in ${k}`, { ...three(), [k]: `See ${l} there` }, `a ${k} with a link that is not http or https`])),
  ].map(([what, set, error]) => ({
    name: `art direction: ${what} twice ends not passed, and no designer runs`,
    args: stageArgs,
    reply: artDirector(() => set),
    returns: { ...refusedRun, error },
    dispatches: [art(1), art(2)],
  })),
  {
    name: 'art direction: a run without craft or library text has no such section',
    args: { ...stageArgs, craftText: '', tasteText: undefined },
    reply: artDirector(() => three()),
    returns: { passed: true, rounds: 1, directions: three().directions, ...files },
    dispatches: [art(1)],
    unprompted: { 'art director · round 1': ['Craft', 'Taste library'] },
  },
  {
    name: 'art direction: a name and axes of 160 characters pass, and the schema caps them',
    args: stageArgs,
    reply: artDirector(() => three(wide)),
    returns: { passed: true, rounds: 1, directions: three(wide).directions, ...files },
    dispatches: [art(1)],
    capped: { 'art director · round 1': [...['name', 'type', 'colour', 'structure', 'tone'].map((k) => [k, 160]), ...CAPS] },
  },
  {
    name: 'art direction: files at their caps with http and https links pass, and the schema caps them',
    args: stageArgs,
    reply: artDirector(() => ({ ...three(), page: 'x'.repeat(200000), ...fine })),
    returns: { passed: true, rounds: 1, directions: three().directions, ...files, page: 'x'.repeat(200000), ...fine },
    dispatches: [art(1)],
    capped: { 'art director · round 1': [...['name', 'type', 'colour', 'structure', 'tone'].map((k) => [k, 160]), ...CAPS] },
  },
  {
    name: 'art direction: two text fields at exactly 20000 characters pass',
    args: stageArgs,
    reply: artDirector(() => ({ ...three(), directionsText: 'x'.repeat(20000), referencesText: 'x'.repeat(20000) })),
    returns: { passed: true, rounds: 1, directions: three().directions, ...files, directionsText: 'x'.repeat(20000), referencesText: 'x'.repeat(20000) },
    dispatches: [art(1)],
  },
  {
    name: 'art direction: an idea has no such cap: 161 characters over two lines pass',
    args: stageArgs,
    reply: artDirector(() => three(told)),
    returns: { passed: true, rounds: 1, directions: three(told).directions, ...files },
    dispatches: [art(1)],
  },
  {
    name: 'art direction: no reference at all passes: no network is not a refusal',
    args: stageArgs,
    reply: artDirector(() => ({ directions: [1, 2, 3].map((n) => look(n, { references: [] })), ...files })),
    returns: { passed: true, rounds: 1, directions: [1, 2, 3].map((n) => look(n, { references: [] })), ...files },
    dispatches: [art(1)],
  },
  {
    name: 'art direction: an art director that returns nothing ends the stage, not dispatched again',
    args: stageArgs,
    reply: () => null,
    returns: { passed: false, rounds: 1, directions: [], error: 'the art director returned no directions' },
    dispatches: [art(1)],
  },
  {
    name: 'art direction: an art director that throws is retried once',
    args: stageArgs,
    reply: (d) => {
      if (!d.label.endsWith('· retry')) throw new Error('lost')
      return three()
    },
    returns: { passed: true, rounds: 1, directions: three().directions, ...files },
    dispatches: [art(1), { agentType: 'gtm:art-director', label: 'art director · round 1 · retry' }],
  },
  ...[
    ['a stage', { stage: 'moodboard' }, 'stage "moodboard" unknown'],
    ['a craft', { craft: '../secrets' }, 'craft "../secrets" unknown'],
    ['a craft that starts with a valid job', { craft: 'brand/../../secrets' }, 'craft "brand/../../secrets" unknown'],
  ].map(([what, args, error]) => ({
    name: `art direction: ${what} outside its closed list runs nothing`,
    args,
    reply: () => { throw new Error('nothing runs') },
    returns: { passed: false, screens: [], error },
    dispatches: [],
    log: ['nothing runs'],
  })),
  {
    name: 'art direction: a craft outside its closed list on the stage keeps the directions shape',
    args: { stage: 'directions', craft: '../secrets' },
    reply: () => { throw new Error('nothing runs') },
    returns: { passed: false, rounds: 0, directions: [], error: 'craft "../secrets" unknown' },
    dispatches: [],
    log: ['nothing runs'],
  },
]

// A critic's taste: all five grades at n, or at n but one (`low`) at m.
const grades = (n, low, m) => ({ distinctiveness: n, faithfulness: n, hierarchy: n, typography: n, signature: n, notes: ['n'], ...(low ? { [low]: m } : {}) })
const tasted = (n, t, mustFix = []) => ({ ...score(n, mustFix), taste: t })
const picked = { outDir: 'out', direction: 'out/direction.md', taste: 't.md' }
const seen = (round, board, verdict, scores, tastes, passed = true) => ({ passed, rounds: round, scores, tastes, verdict, board })

const directed = [
  {
    name: 'design direction: the craft reaches both roles, the skills the designer alone',
    args: { ...picked, goFurther: false, craft: 'website', skills: ['/s/a.md'] },
    reply: designReply(() => tasted(9, grades(9))),
    returns: seen(1, 'board 1', tasted(9, grades(9)), [9], [9]),
    dispatches: designRounds(1),
    prompts: { 'designer · round 1': ['Craft: website', 'Optional skills: /s/a.md'], 'critic · round 1': ['Craft: website'] },
    unprompted: { 'critic · round 1': ['Optional skills'] },
  },
  {
    name: 'design direction: a run without skills has no Optional skills line',
    args: { ...picked, goFurther: false, craft: 'website' },
    reply: designReply(() => tasted(9, grades(9))),
    returns: seen(1, 'board 1', tasted(9, grades(9)), [9], [9]),
    dispatches: designRounds(1),
    prompts: { 'designer · round 1': ['Craft: website'] },
    unprompted: { 'designer · round 1': ['Optional skills'], 'critic · round 1': ['Optional skills'] },
  },
  {
    name: 'design direction: a first round above both bars still goes further, then passes',
    args: picked,
    reply: designReply(() => tasted(9, grades(9))),
    returns: seen(2, 'board 2', tasted(9, grades(9)), [9, 9], [9, 9]),
    dispatches: designRounds(2),
    prompts: {
      'designer · round 1': ['Direction, picked by the human: out/direction.md', 'Taste library: t.md', 'Round 1 of 3.'],
      'designer · round 2': ['Go further:', 'Round 2 of 3.', "The critic's verdict on your previous board"],
      'critic · round 1': ['Taste bar: 7/10', 'Direction, picked by the human: out/direction.md', 'Taste library: t.md'],
    },
    unprompted: { 'designer · round 1': ['Go further'], 'critic · round 2': ['Go further'] },
    log: ['Round 1: 9/10, 0 must-fix, taste 9/10'],
    required: { 'critic · round 1': ['score', 'mustFix', 'shouldFix', 'summary', 'taste'] },
  },
  {
    name: 'design direction: the go-further round comes once, the third round polishes',
    args: picked,
    reply: designReply((r) => tasted(r === 3 ? 8 : 7, grades(8))),
    returns: seen(3, 'board 3', tasted(8, grades(8)), [7, 7, 8], [8, 8, 8]),
    dispatches: designRounds(3),
    unprompted: { 'designer · round 3': ['Go further'] },
  },
  {
    name: 'design direction: conformity passed, taste below its bar: another round, not passed',
    args: picked,
    reply: designReply(() => tasted(10, grades(9, 'distinctiveness', 6))),
    returns: seen(3, 'board 3', tasted(10, grades(9, 'distinctiveness', 6)), [10, 10, 10], [6, 6, 6], false),
    dispatches: designRounds(3),
  },
  {
    name: 'design direction: taste passed, one must-fix: another round, not passed',
    args: picked,
    reply: designReply(() => tasted(9, grades(9), ['contrast'])),
    returns: seen(3, 'board 3', tasted(9, grades(9), ['contrast']), [9, 9, 9], [9, 9, 9], false),
    dispatches: designRounds(3),
  },
  ...TASTE_GRADES.map((low) => ({
    name: `design direction: the lowest grade decides, here ${low}`,
    args: picked,
    reply: designReply(() => tasted(9, grades(10, low, 6))),
    returns: seen(3, 'board 3', tasted(9, grades(10, low, 6)), [9, 9, 9], [6, 6, 6], false),
    dispatches: designRounds(3),
  })),
  {
    name: 'design direction: the taste bar holds at exactly 7 by default',
    args: picked,
    reply: designReply(() => tasted(8, grades(7))),
    returns: seen(2, 'board 2', tasted(8, grades(7)), [8, 8], [7, 7]),
    dispatches: designRounds(2),
  },
  ...[[0, 6, false], [-1, 6, false], [11, 7, true], ['high', 6, false], [10, 9, false], [1, 1, true]].map(([tasteBar, t, passed]) => ({
    name: `design direction: tasteBar ${tasteBar} with taste ${t} ${passed ? 'passes' : 'does not pass'}: outside 1..10 reads 7`,
    args: { ...picked, tasteBar, goFurther: false, maxRounds: 1 },
    reply: designReply(() => tasted(9, grades(t))),
    returns: seen(1, 'board 1', tasted(9, grades(t)), [9], [t], passed),
    dispatches: designRounds(1),
  })),
  {
    name: 'design direction: tasteBar sets the bar',
    args: { ...picked, tasteBar: 8, maxRounds: 2 },
    reply: designReply(() => tasted(8, grades(7))),
    returns: seen(2, 'board 2', tasted(8, grades(7)), [8, 8], [7, 7], false),
    dispatches: designRounds(2),
    prompts: { 'critic · round 1': ['Taste bar: 8/10'] },
  },
  ...[
    ['no taste', () => score(9)],
    ['a grade missing', () => tasted(9, { ...grades(9), signature: undefined })],
    ['a grade past 10', () => tasted(9, grades(9, 'signature', 11))],
    ['a grade below 0', () => tasted(9, grades(9, 'hierarchy', -1))],
    ['a grade that is no number', () => tasted(9, grades(9, 'hierarchy', '9'))],
  ].map(([what, verdict]) => ({
    name: `design direction: ${what} reads taste 0 and never passes`,
    args: { ...picked, maxRounds: 2 },
    reply: designReply(verdict),
    returns: seen(2, 'board 2', verdict(), [9, 9], [0, 0], false),
    dispatches: designRounds(2),
  })),
  {
    name: 'design direction: one design round on the team still runs the round that goes further',
    args: { ...picked, maxRounds: 1 },
    reply: designReply(() => tasted(9, grades(9))),
    returns: seen(2, 'board 2', tasted(9, grades(9)), [9, 9], [9, 9]),
    dispatches: designRounds(2),
    prompts: { 'designer · round 2': ['Go further:', 'Round 2 of 2.'] },
  },
  {
    name: 'design direction: goFurther false passes on round 1, both bars still hold',
    args: { ...picked, goFurther: false },
    reply: designReply((r) => tasted(9, r === 1 ? grades(6) : grades(9))),
    returns: seen(2, 'board 2', tasted(9, grades(9)), [9, 9], [6, 9]),
    dispatches: designRounds(2),
    unprompted: { 'designer · round 2': ['Go further'] },
  },
  {
    name: 'design direction: goFurther false keeps one round when the team says one',
    args: { ...picked, goFurther: false, maxRounds: 1 },
    reply: designReply(() => tasted(9, grades(9))),
    returns: seen(1, 'board 1', tasted(9, grades(9)), [9], [9]),
    dispatches: designRounds(1),
  },
  {
    name: 'design direction: a critic lost on the go-further round ends it not passed',
    args: picked,
    reply: designReply((r) => (r === 1 ? tasted(9, grades(9)) : null)),
    returns: seen(1, 'board 2', null, [9], [9], false),
    dispatches: designRounds(2),
  },
  {
    name: 'design direction: every screen goes further, and one below its taste fails the run',
    args: { ...picked, screens: ['home', 'list'], maxRounds: 2 },
    reply: designReply((r, label) => tasted(9, label.includes('list') ? grades(5) : grades(9))),
    returns: {
      passed: false,
      screens: [
        { screen: 'home', ...seen(2, 'board 2', tasted(9, grades(9)), [9, 9], [9, 9]) },
        { screen: 'list', ...seen(2, 'board 2', tasted(9, grades(5)), [9, 9], [5, 5], false) },
      ],
    },
    dispatches: [...screenRounds('home', 2), ...screenRounds('list', 2)],
    prompts: { 'designer · home · round 2': ['Go further:'], 'designer · list · round 2': ['Go further:'] },
  },
]

const design = [
  {
    name: 'design: passes on round 2 at the default bar',
    args: { team: { designer: { model: 'opus', effort: 'medium' }, 'design-critic': { model: 'opus', effort: 'high' } } },
    reply: designReply((r) => score(r === 1 ? 7 : 8)),
    returns: { passed: true, rounds: 2, scores: [7, 8], verdict: score(8), board: 'board 2' },
    dispatches: designRounds(2, { model: 'opus', effort: 'medium' }, { model: 'opus', effort: 'high' }),
  },
  {
    name: 'design: one must-fix fails after the default rounds',
    args: {},
    reply: designReply(() => score(9, ['contrast'])),
    returns: { passed: false, rounds: 3, scores: [9, 9, 9], verdict: score(9, ['contrast']), board: 'board 3' },
    dispatches: designRounds(3),
  },
  {
    name: 'design: a critic that throws is retried once, same model and effort, and passes',
    args: { team: { 'design-critic': { model: 'opus', effort: 'high' } } },
    reply: designReply((r, label) => {
      if (!label.endsWith('· retry')) throw new Error('subagent completed without calling StructuredOutput')
      return score(8)
    }),
    returns: { passed: true, rounds: 1, scores: [8], verdict: score(8), board: 'board 1' },
    dispatches: [
      ...designRounds(1, {}, { model: 'opus', effort: 'high' }),
      critic('critic · round 1 · retry', { model: 'opus', effort: 'high' }),
    ],
    log: ['critic · round 1: lost its structured result, one retry'],
  },
  {
    name: 'design: a critic that throws is retried once and its score counts against the bar',
    args: {},
    reply: designReply((r, label) => {
      if (label === 'critic · round 1') throw new Error('no structured output')
      return score(r === 1 ? 7 : 8)
    }),
    returns: { passed: true, rounds: 2, scores: [7, 8], verdict: score(8), board: 'board 2' },
    dispatches: [...designRounds(1), critic('critic · round 1 · retry'), ...designRounds(2).slice(2)],
    log: ['critic · round 1: lost its structured result, one retry'],
  },
  {
    name: 'design: a critic that returns null stops the loop not passed and is not dispatched again',
    args: {},
    reply: designReply(() => null),
    returns: { passed: false, rounds: 0, scores: [], verdict: null, board: 'board 1' },
    dispatches: designRounds(1),
    log: ['critic · round 1: returned nothing', 'not dispatched again'],
    unlogged: ['retry'],
  },
  {
    name: 'design: two throws stop the loop not passed, no third dispatch',
    args: {},
    reply: designReply(() => {
      throw new Error('subagent completed without calling StructuredOutput')
    }),
    returns: { passed: false, rounds: 0, scores: [], verdict: null, board: 'board 1' },
    dispatches: [...designRounds(1), critic('critic · round 1 · retry')],
    log: ['critic · round 1: no result after its retry, no third dispatch'],
  },
  {
    name: 'design screens: each screen drawn and judged alone, passed when every screen passed',
    args: { outDir: 'out', screens: ['home', 'search'] },
    reply: designReply((r, label) => score(label.includes('search') && r === 1 ? 7 : 8)),
    returns: {
      passed: true,
      screens: [
        { screen: 'home', passed: true, rounds: 1, scores: [8], verdict: score(8), board: 'board 1' },
        { screen: 'search', passed: true, rounds: 2, scores: [7, 8], verdict: score(8), board: 'board 2' },
      ],
    },
    dispatches: [...screenRounds('home', 1), ...screenRounds('search', 2)],
    prompts: {
      'designer · home · round 1': ['Screen: home. Draw this screen alone', 'Output folder: out/home\n'],
      'critic · search · round 2': ['the screen search alone', 'Screen: search.'],
      'designer · search · round 2': ['Output folder: out/search\n', "The critic's verdict on your previous board"],
    },
    unprompted: { 'designer · home · round 1': ['Screen: search'] },
  },
  {
    name: 'design screens: a screen below the bar gets its own full rounds, its sibling passed, the run fails',
    args: { screens: ['home', 'search'] },
    reply: designReply((r, label) => score(label.includes('home') ? 9 : 7)),
    returns: {
      passed: false,
      screens: [
        { screen: 'home', passed: true, rounds: 1, scores: [9], verdict: score(9), board: 'board 1' },
        { screen: 'search', passed: false, rounds: 3, scores: [7, 7, 7], verdict: score(7), board: 'board 3' },
      ],
    },
    dispatches: [...screenRounds('home', 1), ...screenRounds('search', 3)],
    log: ['search: Round 3: 7/10'],
  },
  {
    name: 'design screens: maxRounds 2 is each screen own cap',
    args: { maxRounds: 2, screens: ['a', 'b', 'c'] },
    reply: designReply((r, label) => score(label.includes(' b ') ? 9 : 6, label.includes(' b ') ? [] : ['overflow'])),
    returns: {
      passed: false,
      screens: [
        { screen: 'a', passed: false, rounds: 2, scores: [6, 6], verdict: score(6, ['overflow']), board: 'board 2' },
        { screen: 'b', passed: true, rounds: 1, scores: [9], verdict: score(9), board: 'board 1' },
        { screen: 'c', passed: false, rounds: 2, scores: [6, 6], verdict: score(6, ['overflow']), board: 'board 2' },
      ],
    },
    dispatches: [...screenRounds('a', 2), ...screenRounds('b', 1), ...screenRounds('c', 2)],
  },
  {
    name: 'design screens: a designer that throws or returns nothing, or a critic lost twice, ends that screen only',
    args: { screens: ['home', 'list', 'cart', 'search'] },
    reply: (d) => {
      if (d.label === 'designer · home · round 1') throw new Error('designer crashed')
      if (d.label === 'designer · list · round 1') return null
      if (d.label.startsWith('critic · cart')) throw new Error('subagent completed without calling StructuredOutput')
      return designReply(() => score(8))(d)
    },
    returns: {
      passed: false,
      screens: [
        { screen: 'home', passed: false, rounds: 0, scores: [], verdict: null, board: null },
        { screen: 'list', passed: false, rounds: 0, scores: [], verdict: null, board: null },
        { screen: 'cart', passed: false, rounds: 0, scores: [], verdict: null, board: 'board 1' },
        { screen: 'search', passed: true, rounds: 1, scores: [8], verdict: score(8), board: 'board 1' },
      ],
    },
    dispatches: [
      screenRounds('home', 1)[0], screenRounds('list', 1)[0],
      ...screenRounds('cart', 1), critic('critic · cart · round 1 · retry'), ...screenRounds('search', 1),
    ],
    log: ['list: the designer returned nothing, this screen ends not passed'],
  },
  {
    name: 'design screens: a screen listed twice runs nothing',
    args: { screens: ['home', 'search', 'home'] },
    reply: designReply(() => score(9)),
    returns: { passed: false, screens: [], error: 'screen "home" listed twice or not a slug' },
    dispatches: [],
    log: ['Screen "home" is listed twice', 'nothing runs'],
  },
  {
    name: 'design screens: a screen that is not a slug runs nothing',
    args: { screens: ['home', '../etc'] },
    reply: designReply(() => score(9)),
    returns: { passed: false, screens: [], error: 'screen "../etc" listed twice or not a slug' },
    dispatches: [],
  },
  {
    name: 'design screens: a screen that is not a string runs nothing',
    args: { screens: ['home', null] },
    reply: designReply(() => score(9)),
    returns: { passed: false, screens: [], error: 'screen "null" listed twice or not a slug' },
    dispatches: [],
  },
  {
    name: 'design screens: a nested list of screens runs nothing',
    args: { screens: ['home', ['home']] },
    reply: designReply(() => score(9)),
    returns: { passed: false, screens: [], error: 'screen "home" listed twice or not a slug' },
    dispatches: [],
  },
  {
    name: 'design screens: screens given as a plain string run nothing',
    args: { screens: 'home,search' },
    reply: designReply(() => score(9)),
    returns: { passed: false, screens: [], error: 'screen "home,search" listed twice or not a slug' },
    dispatches: [],
  },
  {
    name: 'design screens: one screen runs the loop as today',
    args: { outDir: 'out', screens: ['home'] },
    reply: designReply(() => score(8)),
    returns: { passed: true, rounds: 1, scores: [8], verdict: score(8), board: 'board 1' },
    dispatches: designRounds(1),
    prompts: { 'designer · round 1': ['Output folder: out\n'] },
    unprompted: { 'designer · round 1': ['Screen:'], 'critic · round 1': ['Screen:', 'alone'] },
  },
  {
    name: 'design: without a direction, a craft, skills and a library change nothing',
    args: { outDir: 'out', craft: 'website', skills: ['/s/a.md'], taste: 't.md', goFurther: true },
    reply: designReply(() => score(8)),
    returns: { passed: true, rounds: 1, scores: [8], verdict: score(8), board: 'board 1' },
    dispatches: designRounds(1),
    unprompted: { 'designer · round 1': ['Craft', 'Optional skills', 'Direction', 'Go further'], 'critic · round 1': ['Craft', 'Optional skills', 'Taste bar'] },
    unlogged: ['taste'],
    required: { 'critic · round 1': ['score', 'mustFix', 'shouldFix', 'summary'] },
  },
  ...stages,
  ...directed,
].map((s) => ({ workflow: 'design-loop', ...s }))

const scenarios = [...deliver, ...design]

const failures = []
const differs = (where, what, expected, actual) =>
  failures.push(`${where}: ${what} differs\nexpected:\n${canon(expected)}\nactual:\n${canon(actual)}`)

for (const s of scenarios) {
  const where = `${s.workflow} / ${s.name}`
  if (!('returns' in s) || !('dispatches' in s)) {
    failures.push(`${where}: scenario needs both returns and dispatches`)
    continue
  }
  try {
    const src = readFileSync(join(folder, `${s.workflow}.js`), 'utf8')
    const { value, dispatches, logs, prompts, extra, required, capped, tags, kinds } = await run(s.workflow, src, s.args, s.reply)
    // The trace is compared only where a scenario states it: every other key is compared exactly.
    const { trace, ...rest } = value && typeof value === 'object' ? value : { trace: undefined }
    const shown = s.returns && typeof s.returns === 'object' && 'trace' in s.returns ? value : value && typeof value === 'object' ? rest : value
    if (s.workflow === 'deliver-task' && !trace) failures.push(`${where}: returned no trace`)
    if (canon(shown) !== canon(s.returns)) differs(where, 'returned value', s.returns, shown)
    if (canon(dispatches) !== canon(s.dispatches)) differs(where, 'dispatches', s.dispatches, dispatches)
    // The expected entry is a set of fragments that exactly one log line must hold together.
    if (s.log && logs.filter((line) => s.log.every((part) => line.includes(part))).length !== 1) differs(where, 'log', s.log, logs)
    // Each entry of `logs` is such a set of fragments too, each held by exactly one line.
    for (const set of s.logs || []) if (logs.filter((line) => set.every((part) => line.includes(part))).length !== 1) differs(where, 'logs', set, logs)
    // And no log line may hold any of these.
    for (const part of s.unlogged || []) if (logs.some((line) => line.includes(part))) differs(where, `log without "${part}"`, [], logs)
    // A scenario may plant such a field on purpose, as a model adding one; it lists each by path.
    const unplanted = extra.filter((f) => !(s.undeclared || []).includes(f))
    if (unplanted.length) {
      failures.push(`${where}: reply fields the schema does not declare: ${unplanted.join(', ')}`)
    }
    // The schema sent to each listed label requires exactly these fields.
    for (const [label, fields] of Object.entries(s.required || {})) if (canon(required[label]) !== canon(fields)) differs(where, `fields required of ${label}`, fields, required[label])
    // The schema sent to each listed label caps exactly these fields of a direction, then of the return.
    for (const [label, fields] of Object.entries(s.capped || {})) if (canon(capped[label]) !== canon(fields)) differs(where, `fields capped for ${label}`, fields, capped[label])
    // The schema sent to each listed label declares a finding's `sheet` exactly so, or not at all (null).
    for (const [label, field] of Object.entries(s.tags || {})) if (canon(tags[label]) !== canon(field)) differs(where, `sheet field of ${label}`, field, tags[label])
    // The schema sent to each listed label declares a finding's `category` exactly so.
    for (const [label, field] of Object.entries(s.categories || {})) if (canon(kinds[label]) !== canon(field)) differs(where, `category field of ${label}`, field, kinds[label])
    // The prompt sent to each listed label holds every fragment given for it, and none of the unprompted.
    for (const [label, parts] of Object.entries(s.prompts || {})) {
      for (const part of parts) if (!(prompts[label] || '').includes(part)) failures.push(`${where}: prompt of ${label} lacks "${part}"`)
    }
    for (const [label, parts] of Object.entries(s.unprompted || {})) {
      if (!(label in prompts)) failures.push(`${where}: no dispatch labelled ${label}`)
      for (const part of parts) if ((prompts[label] || '').includes(part)) failures.push(`${where}: prompt of ${label} holds "${part}"`)
    }
  } catch (e) {
    failures.push(`${where}: ${e.message}`)
  }
}

const S1 = 'self-check: a missing runtime global is named'
for (const [src, global] of [
  ['void process', 'process'],
  ['void fetch', 'fetch'],
  ['void require', 'require'],
]) {
  const want = `probe: runtime global ${global} is not provided`
  const got = await run('probe', src, {}, () => null).then(() => 'no error', (e) => e.message)
  if (got !== want) differs(S1, 'returned value', want, got)
}

const S3 = 'self-check: a reply field the schema does not declare is named'
const PROBE = { type: 'object', properties: { findings: { type: 'array', items: { type: 'object', properties: { summary: { type: 'string' } } } } } }
const caught = await run('probe', "void await agent('p', { label: 'x', schema: args })", PROBE,
  () => ({ findings: [{ summary: 's', status: 'addressed' }], note: 'n' }))
if (canon(caught.extra) !== canon(['x.findings[0].status', 'x.note'])) differs(S3, 'returned value', ['x.findings[0].status', 'x.note'], caught.extra)

const S2 = 'self-check: a workflow without scenario is named'
const probe = unscripted(['deliver-task.js', 'design-loop.js', 'extra.js'], scenarios)
if (canon(probe) !== canon(['extra.js'])) differs(S2, 'returned value', ['extra.js'], probe)
for (const file of unscripted(readdirSync(folder), scenarios)) failures.push(`${file}: no scenario in scripts/workflows.test.mjs`)

// A skill must hand a workflow every argument the workflow reads: one left out falls back to the
// workflow's default without a word. Every workflow must be run by one such argument block, so a
// reworded skill cannot slip past this check.
const skills = new URL('../plugins/gtm/skills/', import.meta.url).pathname
const RUN = /Run the workflow `gtm:([\w-]+)` with args:?\s*`\{([\s\S]*?)\}`/g
const handed = new Set()
for (const dir of readdirSync(skills)) {
  const text = readFileSync(join(skills, dir, 'SKILL.md'), 'utf8')
  for (const [, workflow, block] of text.matchAll(RUN)) {
    handed.add(workflow)
    const file = join(folder, `${workflow}.js`)
    if (!existsSync(file)) {
      failures.push(`skills/${dir}/SKILL.md: runs gtm:${workflow}, which is not in plugins/gtm/workflows`)
      continue
    }
    const src = readFileSync(file, 'utf8')
    for (const name of new Set([...src.matchAll(/\b(?:A|args)\.(\w+)/g)].map((m) => m[1]))) {
      // In key position only: first in the block or after a comma, never inside a value.
      if (!new RegExp(`(?:^|,)\\s*${name}\\b`).test(block)) failures.push(`skills/${dir}/SKILL.md: args for ${workflow} omit ${name}`)
    }
  }
}
for (const file of readdirSync(folder)) {
  if (file.endsWith('.js') && !handed.has(file.slice(0, -3))) failures.push(`${file}: no skill runs it with an args block`)
}

if (failures.length) {
  console.error(failures.join('\n\n'))
  process.exit(1)
}
console.log(`workflow test: ${scenarios.length} scenarios, 3 self-checks and ${handed.size} skill hand-offs OK`)
