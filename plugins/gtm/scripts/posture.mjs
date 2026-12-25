#!/usr/bin/env node
// Posture: reads a repository's CI/CD posture and prints each gap as `<id> <where>`, never a
// workflow's content or a secret; a file, job or branch name it reads is printed only in a plain
// shape, else by a short hash of it. It reads the workflow files (.github/workflows,
// .forgejo/workflows), the repository's own files and its agent config (Claude Code settings,
// hooks, `.mcp.json`, agent files), and, when the remote is GitHub and `gh`
// answers, the rules on each long-lived branch, through read-only `gh api` calls. It writes
// nothing. Gaps are findings, not failures: exit 0; a usage error exits 2. No dependencies.
//
// node posture.mjs [--json] [--branches <glob>,...] <repo>
// --branches adds long-lived branch patterns (`dev`, `release/*`) to the default branch.
// What `gh` cannot read is `rules.unknown` or `secrets.unknown`: check it by hand.
import { readdirSync, readFileSync, lstatSync, statSync, realpathSync, existsSync } from 'node:fs'
import { join, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const argv = process.argv.slice(2)
const usage = () => { console.error('usage: node posture.mjs [--json] [--branches <glob>,...] <repo>'); process.exit(2) }
const bi = argv.indexOf('--branches')
const rest = argv.filter((a, i) => !(bi >= 0 && i === bi + 1))
const flags = rest.filter((a) => a.startsWith('--'))
const pos = rest.filter((a) => !a.startsWith('--'))
if (pos.length !== 1 || flags.some((f) => !['--json', '--branches'].includes(f)) || new Set(flags).size !== flags.length) usage()
if (bi >= 0 && !/^[A-Za-z0-9._/*-]+(,[A-Za-z0-9._/*-]+)*$/.test(argv[bi + 1] || '')) usage()
const repo = pos[0]
try { if (!lstatSync(repo).isDirectory()) usage() } catch { usage() }
const json = flags.includes('--json')
const patterns = bi >= 0 ? argv[bi + 1].split(',') : []

const gaps = []
const gap = (id, where = '') => gaps.push({ id, where })
const indent = (l) => l.match(/^ */)[0].length
const blankOrComment = (l) => /^\s*(#.*)?$/.test(l)
const uncomment = (l) => l.replace(/(^|\s)#.*$/, '')

// A top-level key's value, comments out: the rest of its line and the indented lines under it.
const topBlock = (lines, key) => {
  const head = new RegExp(`^["']?${key}["']?:`)
  const i = lines.findIndex((l) => head.test(l))
  if (i < 0) return null
  let end = i + 1
  while (end < lines.length && (blankOrComment(lines[end]) || /^\s/.test(lines[end]))) end++
  return lines.slice(i, end).map(uncomment).join('\n').replace(head, '')
}

const SECRET = /(?<![A-Za-z0-9])(?:sk-ant-[\w-]{20,}|sk-(?:proj|svcacct|admin)-[\w-]{20,}|sk-or-v1-[0-9a-f]{32,}|sk-[A-Za-z0-9]{32,}|sk_live_[0-9A-Za-z]{24,}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{22,}|xox[abpr]-[\w-]{10,}|AKIA[0-9A-Z]{16}|glpat-[\w-]{20,}|AIza[\w-]{35}|hf_[A-Za-z]{30,}|npm_[A-Za-z0-9]{36})/
// A name is the scanned repository's text: printed only in a plain shape, never secret-shaped,
// else as `#` and the first 16 hex of its sha256, stable across readings so a ruling stays on the
// name it was given for, and no text of the repository reaches whoever reads the gaps.
const hid = (s) => `#${createHash('sha256').update(s).digest('hex').slice(0, 16)}`
const shown = (s, re) => (re.test(s) && !SECRET.test(s) ? s : hid(s))
const FILE = /^[\w.-]{1,64}$/, KEY = /^[\w-]{1,64}$/, BRANCH = /^[\w.\/*-]{1,100}$/

// The workflow files, regular files only.
const workflows = []
for (const d of ['.github/workflows', '.forgejo/workflows']) {
  let names = []
  try { names = readdirSync(join(repo, d)) } catch { continue }
  for (const n of names.filter((n) => /\.ya?ml$/.test(n)).sort()) {
    const p = join(repo, d, n)
    try { if (lstatSync(p).isFile()) workflows.push({ file: `${d}/${shown(n, FILE)}`, text: readFileSync(p, 'utf8') }) } catch {}
  }
}
const all = workflows.map((w) => w.text).join('\n')

// The checks a pull request runs, by the name GitHub gives them; a name built from an expression
// cannot be read here and is left out.
const prJobs = []
for (const { file, text } of workflows) {
  const lines = text.split('\n')
  lines.forEach((l, i) => {
    const m = /^\s*(?:-\s+)?uses:\s*["']?([^\s"'#]+)/.exec(l)
    if (!m || m[1].startsWith('./')) return
    const ok = m[1].startsWith('docker://') ? /@sha256:[0-9a-f]{64}$/.test(m[1]) : /@[0-9a-f]{40}$/.test(m[1])
    if (!ok) gap('wf.unpinned', `${file}:${i + 1}`)
    if (!/^actions\/checkout@/.test(m[1])) return
    // This step's own lines: up to the next step or the next top-level key.
    let end = i + 1
    while (end < lines.length && !/^\s*-\s/.test(lines[end]) && !/^\S/.test(lines[end])) end++
    if (!lines.slice(i + 1, end).some((n) => /persist-credentials:\s*false\b/.test(uncomment(n)))) gap('wf.credentials', `${file}:${i + 1}`)
  })
  // Top-level permissions: missing, or any write, leaves the token wider than read.
  const perm = topBlock(lines, 'permissions')
  if (perm === null || /write/.test(perm)) gap('wf.permissions', file)
  const on = topBlock(lines, 'on') || ''
  if (/\bpull_request_target\b/.test(on) && /github\.event\.pull_request\.head\.(sha|ref)|github\.head_ref/.test(text)) gap('wf.prt-checkout', file)
  if (!/\bpull_request\b(?!_target)/.test(on)) continue
  const j = lines.findIndex((l) => /^jobs:/.test(l))
  let ind = null
  for (let k = j + 1; j >= 0 && k < lines.length; k++) {
    if (blankOrComment(lines[k])) continue
    if (/^\S/.test(lines[k])) break
    if (ind === null) ind = indent(lines[k])
    const key = indent(lines[k]) === ind && /^\s*(["']?)([\w-]+)\1:\s*(#.*)?$/.exec(lines[k])
    if (!key) continue
    let end = k + 1
    while (end < lines.length && (blankOrComment(lines[end]) || indent(lines[end]) > ind)) end++
    const body = lines.slice(k + 1, end).filter((b) => !blankOrComment(b))
    const prop = body.length ? indent(body[0]) : 0
    const named = body.find((b) => indent(b) === prop && /^\s*name:/.test(b))
    const name = named ? uncomment(named).replace(/^\s*name:\s*/, '').replace(/^["']|["']$/g, '').trim() : key[2]
    // A job its `if:` keeps off pull requests never runs as their check.
    const cond = body.find((b) => indent(b) === prop && /^\s*if:/.test(b)) || ''
    const offPr = /event_name\s*==\s*['"]push['"]|event_name\s*!=\s*['"]pull_request['"]|github\.ref\s*==/.test(cond)
    // Matched against the required checks by its name; printed by its file and key, never its
    // free text, so the same key in two workflows stays two gaps.
    if (!name.includes('${{') && !offPr) prJobs.push({ name, key: key[2], file })
  }
}

const has = (re) => re.test(all) || ['.pre-commit-config.yaml', '.pre-commit-config.yml'].some((f) => existsSync(join(repo, f)) && re.test(readFileSync(join(repo, f), 'utf8')))
const any = (files) => files.some((f) => existsSync(join(repo, f)))
if (!any(['.github/dependabot.yml', '.github/dependabot.yaml', 'renovate.json', 'renovate.json5', '.renovaterc', '.renovaterc.json', '.github/renovate.json', '.github/renovate.json5'])) gap('deps.no-updates')
if (!has(/osv-scanner|govulncheck|pip-audit|npm audit|pnpm audit|yarn npm audit|cargo audit|cargo deny|trivy (fs|repo)|dependency-review-action|grype|snyk/)) gap('deps.no-scan')
if (!has(/codeql-action|opengrep|semgrep/)) gap('sast.none')
const image = any(['Dockerfile', 'Containerfile', 'docker/Dockerfile'])
const pkg = /npm publish|twine upload|cargo publish|goreleaser|uv publish|poetry publish/.test(all)
if (image && !/trivy image|trivy-action|grype|docker scout/.test(all)) gap('image.no-scan')
if ((image || pkg) && !/cosign|attest-build-provenance|sigstore/.test(all)) gap('release.no-signature')
if ((image || pkg) && !/syft|sbom/i.test(all)) gap('release.no-sbom')
const secretTool = has(/gitleaks|trufflehog/)

// The agent config the repository carries (Claude Code settings, hooks, the status line, MCP
// servers, agent files): a permission wider than any work needs, remote code run unpinned, a key
// in clear. Heuristics: they catch the common shapes, not every one. The personal
// settings.local.json is the user's, not the repository's: left out. A file name is the
// repository's text: printed only in a plain shape, else by its rank. A file that cannot be read
// (outside the repository through a link, not a regular file, over 1 MiB, unparseable) is
// `agent.unknown`, never read as clean.
const AGENT_MAX = 1 << 20
const CMD_MAX = 4096
const plain = (s) => /^[\w.-]{1,64}$/.test(s) && !SECRET.test(s)
const top = (() => { try { return realpathSync(repo) } catch { return null } })()
const agentFiles = ['.claude/settings.json', '.mcp.json', 'CLAUDE.md', 'AGENTS.md'].map((f) => [f, f])
// A folder past three levels, a link, or a folder that cannot be listed is pushed as is: the loop
// below reads it as unknown. A `.claude/agents` that resolves out of the repository is never
// listed (its names are not the repository's), nor one past 200 entries.
const AGENTS_MAX = 200
const inside = (p) => { try { return !!top && realpathSync(p).startsWith(top + sep) } catch { return false } }
const walk = (rel, depth) => {
  let names = []
  try { names = readdirSync(join(repo, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)) } catch (e) { if (e?.code !== 'ENOENT') push(rel); return }
  for (const d of names) {
    const r = `${rel}/${d.name}`
    if (d.isDirectory()) depth < 3 ? walk(r, depth + 1) : push(r)
    else if (d.isSymbolicLink() || d.name.endsWith('.md')) push(r)
  }
}
const push = (r) => agentFiles.push([r, r.split('/').every((s) => s === '.claude' || s === 'agents' || plain(s)) ? r : `.claude/agents ${hid(r)}`])
if (existsSync(join(repo, '.claude/agents'))) {
  if (inside(join(repo, '.claude/agents'))) walk('.claude/agents', 0)
  if (!inside(join(repo, '.claude/agents')) || agentFiles.length > 4 + AGENTS_MAX) { agentFiles.length = 4; push('.claude/agents') }
}
const SHELL = /\|\s*(?:sudo(?:\s+-\S+)*\s+)?(?:env\s+)?(?:\S*\/)?(?:ba|z|da|k)?sh\b|[$<]\(\s*(?:\S*\/)?(?:curl|wget)\b/
const RUN = /\b(npx|pnpx|bunx|bun\s+x|uvx|uv\s+tool\s+run|pipx\s+run|npm\s+exec|npm\s+x|pnpm\s+dlx|yarn\s+dlx)\s/g
// A package is pinned by an exact version after its name: `pkg@1.2.3`, `@scope/pkg@1.2.3`,
// `pkg==1.2.3`; a range, a tag or a partial version is not.
const PINNED = /^(?:@[\w.-]+\/)?[\w.-]+(?:@|==)\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/
// Every package a runner installs is checked: the one a naming flag gives (the word after it is
// then the command), each `--with`, else the first word. Flags differ by family: for npm-style
// runners `-p` names the package (also written `-p<pkg>`); for uvx and pipx it is the Python.
const FLAGS = {
  js: { named: ['-p', '--package'], with: [], valued: ['--node-options', '--cache', '-c', '--call'], short: ['-p'] },
  py: { named: ['--from', '--spec'], with: ['--with', '-w'], valued: ['--python', '-p'], short: ['-w', '-p'] },
}
// A pinned name from another index or registry is not pinned: any override counts as unpinned.
const INDEX = new Set(['--registry', '--index', '--index-url', '--default-index', '--extra-index-url', '-i'])
const unq = (v) => v.replace(/^["']|["']$/g, '')
const unpinnedRun = (cmd, at, runner) => {
  const F = FLAGS[/^(uvx|uv\s+tool\s+run|pipx\s+run)$/.test(runner) ? 'py' : 'js']
  const t = cmd.slice(at).split(/\s+/).filter(Boolean)
  const pkgs = []
  let named = false
  for (let i = 0; i < t.length; i++) {
    const attached = /^-[a-z][^=]/.test(t[i]) && F.short.includes(t[i].slice(0, 2)) ? [t[i].slice(0, 2), t[i].slice(2)] : null
    const [flag, value] = attached || t[i].split(/=(.*)/s)
    if (!flag.startsWith('-')) {
      if (!named) pkgs.push(t[i])
      return !pkgs.length || pkgs.some((p) => !PINNED.test(unq(p)))
    }
    const val = () => value ?? t[++i] ?? ''
    if ((flag === '--no-install' || flag === '--offline') && (value === undefined || value === 'true')) return false
    if (flag === '--with-requirements' || flag === '--with-editable' || INDEX.has(flag)) return true
    if (F.named.includes(flag)) { pkgs.push(val()); named = true }
    else if (F.with.includes(flag)) pkgs.push(...val().split(','))
    else if (F.valued.includes(flag) && value === undefined) i++
  }
  return true
}
// Past CMD_MAX a command is not read: it counts as remote code run unpinned.
const fetched = (cmd) => cmd.length > CMD_MAX || (/\b(?:curl|wget)\b/.test(cmd) && SHELL.test(cmd)) || [...cmd.matchAll(RUN)].some((m) => unpinnedRun(cmd, m.index + m[0].length, m[1]))
// Each command with its string args (the exec form), anywhere under v. Nesting deep enough to
// overflow the stack throws, and the file reads as unknown.
const line = (v) => [v.command, ...(Array.isArray(v.args) ? v.args : [])].filter((x) => typeof x === 'string').join(' ')
const commands = (v) => (!v || typeof v !== 'object' ? [] : [...(typeof v.command === 'string' ? [line(v)] : []), ...Object.values(v).flatMap(commands)])
// Past 64 KiB of commands in one file, it is not read: unknown.
const CMDS_MAX = 1 << 16
const budget = (cmds) => { if (cmds.reduce((n, c) => n + c.length, 0) > CMDS_MAX) throw new Error('too much'); return cmds }
const WIDE = new Set(['*', 'Bash', 'Bash(*)', 'Bash(*:*)', 'Bash(:*)'])
for (const [f, where] of agentFiles) {
  const p = join(repo, f)
  let text
  try {
    lstatSync(p)
  } catch { continue }
  try {
    const real = realpathSync(p)
    if (!top || !real.startsWith(top + sep) || !statSync(real).isFile() || statSync(real).size > AGENT_MAX) throw new Error('unread')
    text = readFileSync(real, 'utf8')
  } catch { gap('agent.unknown', where); continue }
  if (SECRET.test(text)) gap('agent.secret', where)
  if (!f.endsWith('.json')) continue
  try {
    const o = JSON.parse(text)
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('shape')
    if (f === '.mcp.json') {
      const servers = Object.entries(o.mcpServers || {}).map(([name, s]) => [name, s && typeof s === 'object' ? line(s) : ''])
      budget(servers.map(([, c]) => c))
      servers.forEach(([name, cmd], i) => {
        if (fetched(cmd)) gap('agent.unpinned', `${where} ${plain(name) ? name : hid(name)}`)
      })
      continue
    }
    const allow = Array.isArray(o.permissions?.allow) ? o.permissions.allow : []
    if (o.permissions?.defaultMode === 'bypassPermissions') gap('agent.bypass', where)
    if (allow.some((a) => typeof a === 'string' && WIDE.has(a.trim()))) gap('agent.wide-allow', where)
    const hooks = commands(o.hooks), status = o.statusLine && typeof o.statusLine === 'object' && typeof o.statusLine.command === 'string' ? [line(o.statusLine)] : []
    budget([...hooks, ...status])
    if (hooks.some(fetched)) gap('agent.unpinned', `${where} hooks`)
    if (status.some(fetched)) gap('agent.unpinned', `${where} statusLine`)
  } catch { gap('agent.unknown', where) }
}

// The branch rules, through the owner's own `gh`, read-only; any failure reads as unknown.
const ghText = (path, ...more) => {
  try { return execFileSync('gh', ['api', path, ...more], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }) } catch { return undefined }
}
const gh = (path) => { const t = ghText(path); try { return t === undefined ? undefined : JSON.parse(t) } catch { return undefined } }
let remote = ''
try { remote = execFileSync('git', ['-C', repo, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch {}
const slug = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(remote)
const info = slug && gh(`repos/${slug[1]}/${slug[2]}`)
let rules = 'unknown'
if (!info || typeof info.default_branch !== 'string') {
  gap('rules.unknown', 'check by hand')
  if (!secretTool) gap('secrets.unknown', 'check by hand')
} else {
  rules = 'read'
  const base = `repos/${slug[1]}/${slug[2]}`
  // Push protection shows only to an admin; an absent field is unread, not off.
  const push = info.security_and_analysis?.secret_scanning_push_protection?.status
  if (!secretTool) push === undefined ? gap('secrets.unknown', 'check by hand') : push !== 'enabled' && gap('secrets.none')
  if (info.visibility === 'public' && !/scorecard-action/.test(all)) gap('public.no-scorecard')
  const glob = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`)
  const names = [info.default_branch]
  if (patterns.length) {
    // --paginate prints one JSON array a page, side by side.
    const t = ghText(`${base}/branches`, '--paginate')
    let known
    try { known = t === undefined ? undefined : JSON.parse(`[${t.trim().replace(/\]\s*\[/g, '],[')}]`).flat().map((b) => b.name) } catch {}
    if (!Array.isArray(known)) for (const p of patterns) gap('rules.unknown', p)
    else for (const p of patterns) for (const n of known) if (glob(p).test(n) && !names.includes(n)) names.push(n)
  }
  names.forEach((b, i) => { names[i] = { b, as: shown(b, BRANCH) } })
  for (const { b, as } of names) {
    const got = gh(`${base}/rules/branches/${encodeURIComponent(b)}`)
    if (!Array.isArray(got)) { gap('rules.unknown', as); continue }
    if (!got.length) {
      const br = gh(`${base}/branches/${encodeURIComponent(b)}`)
      gap(!br || typeof br.protected !== 'boolean' ? 'rules.unknown' : br.protected ? 'rules.legacy' : 'rules.none', as)
      continue
    }
    const types = new Set(got.map((r) => r.type))
    if (!types.has('non_fast_forward')) gap('rules.force-push', as)
    const req = got.filter((r) => r.type === 'required_status_checks').flatMap((r) => r.parameters?.required_status_checks || []).map((c) => c.context)
    // A matrix job reports `job (values)`, a reusable workflow's `job / inner`.
    const covered = (job) => req.some((c) => c === job || c.startsWith(`${job} (`) || c.startsWith(`${job} / `))
    if (!req.length) gap('rules.no-required-checks', as)
    else for (const job of prJobs) if (!covered(job.name)) gap('ci.not-required', `${as} ${job.file} ${shown(job.key, KEY)}`)
  }
}

if (json) console.log(JSON.stringify({ rules, gaps }))
else {
  console.log(`posture: ${gaps.length} gaps, rules ${rules}`)
  for (const g of gaps) console.log(g.where ? `${g.id} ${g.where}` : g.id)
}
