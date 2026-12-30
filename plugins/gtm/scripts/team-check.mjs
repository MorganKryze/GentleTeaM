#!/usr/bin/env node
// Team check: compares the `team` arg a skill is about to hand a workflow with the Roles table of
// the project's team.md, so a model or effort copied from another run, another slug's ruling or the
// plugin's template never reaches a dispatch. A role heavier than its row (a heavier model of the
// same ladder, another model, or a higher effort) is a drift; a lighter one is allowed, as a
// `limits: lighter` ruling makes it. A role absent from the arg, or `inherit` on both sides, is
// fine. It prints role names, models and efforts only. No dependencies.
//
// node team-check.mjs <team.md> '<team JSON>'
// Exit 0: `team ok`. Exit 1: one `drift <role> team.md <model>/<effort> given <model>/<effort>`
// line per role, or `team ?` when the file or the JSON cannot be read. Exit 2: usage.
import { readFileSync, lstatSync } from 'node:fs'

const LADDER = ['haiku', 'sonnet', 'opus']
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const WORD = /^[A-Za-z0-9._-]{1,60}$/
const say = (code, lines) => { console.log(lines.join('\n')); process.exit(code) }

const [file, given] = process.argv.slice(2)
if (!file || given === undefined || process.argv.length !== 4) {
  console.error("usage: team-check.mjs <team.md> '<team JSON>'"); process.exit(2)
}
let text = null, team = null
try { if (lstatSync(file).isFile()) text = readFileSync(file, 'utf8') } catch {}
try { team = JSON.parse(given) } catch {}
if (text === null || !team || typeof team !== 'object' || Array.isArray(team)) say(1, ['team ?'])

// The Roles table: rows `| role | model | effort | ... |` under `## Roles`, up to the next heading.
const rows = {}
const roles = text.split(/^## /m).find((s) => s.startsWith('Roles')) || ''
for (const line of roles.split('\n')) {
  const c = line.split('|').map((x) => x.trim())
  if (c.length < 5 || !WORD.test(c[1]) || !WORD.test(c[2]) || c[1] === 'Role' || /^-+$/.test(c[1])) continue
  rows[c[1]] = { model: c[2], effort: c[3] }
}
// A model's family: `opus`, `sonnet` or `haiku` for an alias or a full id; any other word as given.
const family = (m) => LADDER.find((f) => m === f || new RegExp(`^claude-${f}-`).test(m)) || m
const heavier = (row, arg) => {
  if (arg.model !== undefined && arg.model !== 'inherit') {
    if (row.model === 'inherit') return true
    const a = family(String(arg.model)), r = family(row.model)
    if (a !== r && !(LADDER.includes(a) && LADDER.includes(r) && LADDER.indexOf(a) < LADDER.indexOf(r))) return true
  }
  if (arg.effort !== undefined) {
    const a = EFFORTS.indexOf(String(arg.effort)), r = EFFORTS.indexOf(row.effort)
    if (a < 0 || (r >= 0 && a > r)) return true
  }
  return false
}
const show = (x) => `${WORD.test(String(x?.model)) ? x.model : '?'}/${WORD.test(String(x?.effort)) ? x.effort : '?'}`
const drift = []
for (const [role, arg] of Object.entries(team)) {
  if (!WORD.test(role) || !arg || typeof arg !== 'object') { drift.push(`drift ${WORD.test(role) ? role : '?'} team.md ? given ?`); continue }
  const row = rows[role]
  if (!row) { drift.push(`drift ${role} team.md none given ${show(arg)}`); continue }
  if (heavier(row, arg)) drift.push(`drift ${role} team.md ${show(row)} given ${show(arg)}`)
}
say(drift.length ? 1 : 0, drift.length ? drift : ['team ok'])
