// now-facts, mandate: A slug's mandate: the plan's `## Mandate` section or its file, valid only
// when the ledger records its fingerprint.
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { LONG, root, ledger, facts, text, bytes, small, sha, recorded, unfenced } from './core.mjs'

// The mandate of slug s (deliver §1): its file when one exists, valid or not, else the plan's
// section; only the four keys are read, each once, and an invalid mandate is no mandate. A file
// counts only when the ledger text records its fingerprint, checked on its raw bytes first.
export function mandate(s, ledgerText = ledger) {
  const no = (source, why) => ({ valid: false, source, why, done: null, stops: null, budget: null })
  const file = join(root, 'reports', s, 'mandate.md')
  let source = 'file', body
  try {
    lstatSync(file)
    const buf = bytes(file)
    if (buf !== null && recorded(s, ledgerText) !== sha(buf)) return no(source, 'fingerprint')
    body = buf === null ? null : buf.toString('utf8').replace(/^\uFEFF/, '')
  } catch { source = null }
  if (source === null) {
    // A plan saved with CRLF line ends reads as with LF; a lone CR stays inside its line.
    const plan = facts(s).plan, raw = plan ? small(join(root, 'plans', plan)) : null, t = raw === null ? null : unfenced(raw.replace(/\r\n/g, '\n'))
    const m = t && t.match(/^## Mandate[ \t]*\n([\s\S]*?)(?=^#{1,6} |(?![\s\S]))/m)
    if (!m) return no(null, 'none')
    if (!/^> Source: \S/m.test(m[1])) return no('plan', 'source')
    source = 'plan'; body = m[1]
  }
  if (body === null) return no(source, 'unreadable')
  const got = {}
  for (const l of body.split('\n')) {
    const m = l.match(/^- (done when|decides alone|stops for|budget): ([^\n]*)$/)
    if (!m) continue
    if (m[1] in got) return no(source, 'twice')
    got[m[1]] = m[2]
  }
  const done = text(got['done when'], LONG)
  if (!done) return no(source, 'done when')
  if (got['decides alone']?.trim() !== 'reversible') return no(source, 'decides alone')
  const b = got.budget === undefined ? null : got.budget.trim().match(/^([1-9]\d{0,5}) min, ([1-9]\d{0,5})k tokens$/)
  if (got.budget !== undefined && !b) return no(source, 'budget')
  return { valid: true, source, why: null, done, stops: text(got['stops for'], LONG), budget: b ? { minutes: +b[1], k: +b[2] } : null }
}
