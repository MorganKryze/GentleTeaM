#!/usr/bin/env node
// Test for plugins/gtm/scripts/team-check.mjs: a team.md shaped as a project's, then one call per
// case, each checking the exit and the printed lines. The first case is the drift seen in a real
// project: team.md said `implementer | sonnet | medium`, the skill handed opus/high. Run by
// scripts/validate.mjs. No dependencies.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

const script = new URL('../plugins/gtm/scripts/team-check.mjs', import.meta.url).pathname
const dir = mkdtempSync(join(tmpdir(), 'gtm-team-check-'))
const errors = []
try {
  const md = join(dir, 'team.md')
  writeFileSync(md, `# Team settings

## Roles
| Role | Model | Effort | Why | Decided |
| --- | --- | --- | --- | --- |
| implementer | sonnet | medium | the plan carries the thinking | 2026-11-02 |
| reviewer | opus | medium | runs on every task | 2026-11-02 |
| security-reviewer | opus | high | a miss is the costliest | 2026-11-02 |
| release-qa | inherit | low | runs a script | 2026-11-02 |

## Specialists
| implementer | haiku | low | not a role row | 2026-11-02 |
`)
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  const check = (name, team, exit, out) => {
    const r = run([md, typeof team === 'string' ? team : JSON.stringify(team)])
    if (r.status !== exit || r.stdout.trim() !== out) errors.push(`${name}: exit ${r.status}, ${JSON.stringify(r.stdout.trim())}; want ${exit}, ${JSON.stringify(out)}`)
  }
  check('a heavier model and effort than the row', { implementer: { model: 'opus', effort: 'high' } }, 1, 'drift implementer team.md sonnet/medium given opus/high')
  check('a heavier model alone', { implementer: { model: 'opus', effort: 'medium' } }, 1, 'drift implementer team.md sonnet/medium given opus/medium')
  check('the row as written', { implementer: { model: 'sonnet', effort: 'medium' }, reviewer: { model: 'opus', effort: 'medium' } }, 0, 'team ok')
  check('a full id of the row model', { implementer: { model: 'claude-sonnet-5-6', effort: 'medium' } }, 0, 'team ok')
  check('a lighter model and effort', { reviewer: { model: 'sonnet', effort: 'low' }, implementer: { model: 'haiku', effort: 'low' } }, 0, 'team ok')
  check('a higher effort alone', { 'security-reviewer': { model: 'opus', effort: 'xhigh' } }, 1, 'drift security-reviewer team.md opus/high given opus/xhigh')
  check('a model off the ladder', { implementer: { model: 'fable', effort: 'medium' } }, 1, 'drift implementer team.md sonnet/medium given fable/medium')
  check('an effort off the ladder', { implementer: { model: 'sonnet', effort: 'turbo' } }, 1, 'drift implementer team.md sonnet/medium given sonnet/turbo')
  check('a role with no row', { designer: { model: 'opus', effort: 'high' } }, 1, 'drift designer team.md none given opus/high')
  check('an inherit row given a model', { 'release-qa': { model: 'opus', effort: 'low' } }, 1, 'drift release-qa team.md inherit/low given opus/low')
  check('an inherit row given inherit', { 'release-qa': { model: 'inherit', effort: 'low' } }, 0, 'team ok')
  check('a row from another section is no role row', { implementer: { model: 'sonnet', effort: 'medium' } }, 0, 'team ok')
  check('a name off the alphabet', { 'x; rm -rf ~': { model: 'opus' } }, 1, 'drift ? team.md ? given ?')
  check('JSON that is not an object', '[1]', 1, 'team ?')
  check('JSON that does not parse', '{', 1, 'team ?')
  const missing = run([join(dir, 'none.md'), '{}'])
  if (missing.status !== 1 || missing.stdout.trim() !== 'team ?') errors.push(`a missing team.md: exit ${missing.status}`)
  const usage = run([md])
  if (usage.status !== 2 || usage.stdout !== '') errors.push(`usage: exit ${usage.status}`)
} finally { rmSync(dir, { recursive: true, force: true }) }
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }
console.log('team-check: drift, rows, ladders and refusals OK')
