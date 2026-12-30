#!/usr/bin/env node
// Test for plugins/gtm/scripts/team-check.mjs: a team.md shaped as a project's, then one call per
// case, each checking the exit and the printed lines. The first case is the drift seen in a real
// project: team.md said `implementer | sonnet | medium`, the skill handed opus/high. Every case
// starts from the full team the rows give and changes what it names. Run by scripts/validate.mjs.
// No dependencies.
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

const script = new URL('../plugins/gtm/scripts/team-check.mjs', import.meta.url).pathname
const dir = mkdtempSync(join(tmpdir(), 'gtm-team-check-'))
const errors = []
try {
  const md = join(dir, 'team.md')
  writeFileSync(md, `# Team settings

## Roles history
| implementer | opus | high | an old row | 2026-10-01 |

## Roles
| Role | Model | Effort | Why | Decided |
| --- | --- | --- | --- | --- |
| implementer | sonnet | medium | the plan carries the thinking | 2026-11-02 |
| reviewer | opus | medium | runs on every task | 2026-11-02 |
| security-reviewer | Opus | high | a miss is the costliest | 2026-11-02 |
| release-qa | inherit | low | runs a script | 2026-11-02 |
| researcher | opus | high | not dispatched by a delivery | 2026-11-02 |

| implementer | haiku | low | a second table in the section | 2026-11-02 |

## Specialists
| reviewer | haiku | low | not a role row | 2026-11-02 |
`)
  const FULL = { implementer: { model: 'sonnet', effort: 'medium' }, reviewer: { model: 'opus', effort: 'medium' }, 'security-reviewer': { model: 'opus', effort: 'high' } }
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  const check = (name, team, exit, out, more = []) => {
    const r = run([md, typeof team === 'string' ? team : JSON.stringify(team), ...more])
    if (r.status !== exit || r.stdout.trim() !== out) errors.push(`${name}: exit ${r.status}, ${JSON.stringify(r.stdout.trim())}; want ${exit}, ${JSON.stringify(out)}`)
  }
  const w = (over) => ({ ...FULL, ...over })
  check('a heavier model and effort than the row', w({ implementer: { model: 'opus', effort: 'high' } }), 1, 'drift implementer team.md sonnet/medium given opus/high')
  check('a heavier model alone', w({ implementer: { model: 'opus', effort: 'medium' } }), 1, 'drift implementer team.md sonnet/medium given opus/medium')
  check('the rows as written', FULL, 0, 'team ok')
  check('a full id of the row model', w({ implementer: { model: 'claude-sonnet-5-6', effort: 'medium' } }), 0, 'team ok')
  check('a lighter model with no ruling', w({ reviewer: { model: 'haiku', effort: 'medium' } }), 1, 'drift reviewer team.md opus/medium given haiku/medium')
  check('a lighter effort with no ruling', w({ 'security-reviewer': { model: 'opus', effort: 'low' } }), 1, 'drift security-reviewer team.md opus/high given opus/low')
  check('a lighter role its ruling names', w({ reviewer: { model: 'sonnet', effort: 'low' } }), 0, 'team ok', ['--lighter', 'reviewer'])
  check('a heavier role a ruling names', w({ reviewer: { model: 'opus', effort: 'high' } }), 1, 'drift reviewer team.md opus/medium given opus/high', ['--lighter', 'reviewer'])
  check('a heavier model a ruling names', w({ implementer: { model: 'opus', effort: 'medium' } }), 1, 'drift implementer team.md sonnet/medium given opus/medium', ['--lighter', 'implementer'])
  check('a lighter role another ruling names', w({ reviewer: { model: 'haiku', effort: 'medium' } }), 1, 'drift reviewer team.md opus/medium given haiku/medium', ['--lighter', 'implementer'])
  check('a higher effort alone', w({ 'security-reviewer': { model: 'opus', effort: 'xhigh' } }), 1, 'drift security-reviewer team.md opus/high given opus/xhigh')
  check('a model off the ladder', w({ implementer: { model: 'fable', effort: 'medium' } }), 1, 'drift implementer team.md sonnet/medium given fable/medium')
  check('an effort off the ladder', w({ implementer: { model: 'sonnet', effort: 'turbo' } }), 1, 'drift implementer team.md sonnet/medium given sonnet/turbo')
  check('a role with no row', w({ designer: { model: 'opus', effort: 'high' } }), 1, 'drift designer team.md none given opus/high')
  check('a row left out', { reviewer: FULL.reviewer, 'security-reviewer': FULL['security-reviewer'] }, 1, 'drift implementer team.md sonnet/medium given none')
  check('a row given no model', w({ implementer: { effort: 'medium' } }), 1, 'drift implementer team.md sonnet/medium given ?/medium')
  check('an empty team', {}, 1, 'drift implementer team.md sonnet/medium given none\ndrift reviewer team.md opus/medium given none\ndrift security-reviewer team.md opus/high given none')
  check('an inherit row given a model', w({ 'release-qa': { model: 'opus', effort: 'low' } }), 1, 'drift release-qa team.md inherit/low given opus/low')
  check('an inherit row given inherit', w({ 'release-qa': { model: 'inherit', effort: 'low' } }), 0, 'team ok')
  check('a name off the alphabet', w({ 'x; rm -rf ~': { model: 'opus' } }), 1, 'drift ? team.md ? given ?')
  check('a model off the alphabet prints ?', w({ implementer: { model: 'opus\nrm -rf ~', effort: 'medium' } }), 1, 'drift implementer team.md sonnet/medium given ?/medium')
  check('JSON that is not an object', '[1]', 1, 'team ?')
  check('JSON that does not parse', '{', 1, 'team ?')
  const missing = run([join(dir, 'none.md'), '{}'])
  if (missing.status !== 1 || missing.stdout.trim() !== 'team ?') errors.push(`a missing team.md: exit ${missing.status}`)
  symlinkSync(md, join(dir, 'link.md'))
  const link = run([join(dir, 'link.md'), JSON.stringify(FULL)])
  if (link.status !== 1 || link.stdout.trim() !== 'team ?') errors.push(`a linked team.md: exit ${link.status}, ${link.stdout.trim()}`)
  for (const args of [[md], [md, '{}', '--lighter'], [md, '{}', '--other', 'x']]) {
    const usage = run(args)
    if (usage.status !== 2 || usage.stdout !== '') errors.push(`usage ${args.slice(1).join(' ')}: exit ${usage.status}`)
  }
} finally { rmSync(dir, { recursive: true, force: true }) }
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }
console.log('team-check: drift, rows, ladders, rulings and refusals OK')
