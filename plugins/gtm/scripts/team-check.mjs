#!/usr/bin/env node
// Team check: compares the `team` arg a skill is about to hand a workflow with the Roles table of
// the project's team.md, so a model or effort copied from another run, another slug's ruling or the
// plugin's template never reaches a dispatch. Each role must match its row: a role heavier than
// its row (a heavier model of the same ladder, another model, or a higher effort) is a drift; a
// lighter one too, unless `--lighter` names it, as this slug's `limits: lighter` ruling does. A row
// with a model but `inherit`, for a role a delivery dispatches, that the arg leaves out or gives no
// model is a drift: the agent's own default would run. It prints role names, models and efforts only. No dependencies.
//
// node team-check.mjs <team.md> '<team JSON>' [--lighter <role>[,<role>]...]
// Exit 0: `team ok`. Exit 1: one `drift <role> team.md <model>/<effort> given <model>/<effort>`
// line per role, or `team ?` when the file or the JSON cannot be read. Exit 2: usage.
import { readFileSync, lstatSync } from 'node:fs'

const LADDER = ['haiku', 'sonnet', 'opus']
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const WORD = /^[A-Za-z0-9._-]{1,60}$/
// The roles the delivery workflow dispatches: each must reach it with its row's model.
const DISPATCHED = ['implementer', 'reviewer', 'security-reviewer', 'data-reviewer', 'ux-qa']
const say = (code, lines) => { console.log(lines.join('\n')); process.exit(code) }

const [file, given, flag, list] = process.argv.slice(2)
const usage = () => { console.error("usage: team-check.mjs <team.md> '<team JSON>' [--lighter <role>[,<role>]...]"); process.exit(2) }
if (!file || given === undefined || ![4, 6].includes(process.argv.length) || (flag !== undefined && (flag !== '--lighter' || !list))) usage()
const LIGHTER = new Set(list ? list.split(',') : [])
let text = null, team = null
try { if (lstatSync(file).isFile()) text = readFileSync(file, 'utf8') } catch {}
try { team = JSON.parse(given) } catch {}
if (text === null || !team || typeof team !== 'object' || Array.isArray(team)) say(1, ['team ?'])

// The Roles table: rows `| role | model | effort | ... |` under the heading `## Roles` itself, up
// to the next heading; a role's first row counts, a model cell in any case.
const rows = {}
const roles = text.split(/^## /m).find((s) => /^Roles[ \t]*\r?\n/.test(s)) || ''
for (const line of roles.split('\n')) {
  const c = line.split('|').map((x) => x.trim())
  if (c.length < 5 || !WORD.test(c[1]) || !WORD.test(c[2]) || c[1] === 'Role' || /^-+$/.test(c[1])) continue
  if (!Object.hasOwn(rows, c[1])) rows[c[1]] = { model: c[2].toLowerCase(), effort: c[3].toLowerCase() }
}
// A model's family: `opus`, `sonnet` or `haiku` for an alias or a full id; any other word as given.
const family = (m) => LADDER.find((f) => m === f || new RegExp(`^claude-${f}-`).test(m)) || m
// Off its row: another model, or another effort; a lighter one is off only when `light` is false.
const off = (row, arg, light) => {
  if (row.model !== 'inherit' && (arg.model === undefined || arg.model === 'inherit')) return true
  if (arg.model !== undefined && arg.model !== 'inherit') {
    if (row.model === 'inherit') return true
    const a = family(String(arg.model)), r = family(row.model)
    if (a !== r && !(light && LADDER.includes(a) && LADDER.includes(r) && LADDER.indexOf(a) < LADDER.indexOf(r))) return true
  }
  if (arg.effort !== undefined) {
    const a = EFFORTS.indexOf(String(arg.effort)), r = EFFORTS.indexOf(row.effort)
    if (a < 0 || (r >= 0 && a > r) || (r >= 0 && !light && a < r)) return true
  }
  return false
}
const shown = (v) => (typeof v === 'string' && WORD.test(v) ? v : '?')
const show = (x) => `${shown(x?.model)}/${shown(x?.effort)}`
const drift = []
for (const [role, arg] of Object.entries(team)) {
  if (!WORD.test(role) || !arg || typeof arg !== 'object') { drift.push(`drift ${WORD.test(role) ? role : '?'} team.md ? given ?`); continue }
  const row = rows[role]
  if (!row) { drift.push(`drift ${role} team.md none given ${show(arg)}`); continue }
  if (off(row, arg, LIGHTER.has(role))) drift.push(`drift ${role} team.md ${show(row)} given ${show(arg)}`)
}
for (const [role, row] of Object.entries(rows)) if (DISPATCHED.includes(role) && row.model !== 'inherit' && !Object.hasOwn(team, role)) drift.push(`drift ${role} team.md ${show(row)} given none`)
say(drift.length ? 1 : 0, drift.length ? drift : ['team ok'])
