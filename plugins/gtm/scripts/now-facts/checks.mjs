// now-facts, checks: The allowlist checks shared by the decision card and the sheet: Refused, the
// field checks, the pieces.
import { readFileSync, fstatSync, realpathSync, openSync, closeSync, constants } from 'node:fs'
import { join, relative, isAbsolute, sep } from 'node:path'
import { root, repo, real, rel, text, small, kind, unfenced } from './core.mjs'

// decision.v1 (A3 to A9), an allowlist: every key required, nothing else; any miss throws a
// Refused naming the field by the shape's own keys and indices, never by a key or value it was given.
export class Refused { constructor(field, why) { this.field = field; this.why = why } }
export const refuse = (field, why) => { throw new Refused(field, why) }
export const at = (f, k) => (f ? `${f}.${k}` : k)
// A text: a string, non-empty once trimmed, no control (C0, C1), format, lone surrogate, line or
// paragraph separator character, at most n code points.
export const BAD = /[\x00-\x1f\x7f-\x9f\p{Cf}\p{Cs}\u2028\u2029]/u
export const txt = (v, n, f) => { if (typeof v !== 'string') refuse(f, 'type'); if (!v.trim() || BAD.test(v)) refuse(f, 'text'); if ([...v].length > n) refuse(f, 'length'); return v }
export const orNull = (v, f, check) => (v === null ? null : check(v, f))
export const upTo = (n) => (v, f) => txt(v, n, f)
export const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/
export const iso = (v, f) => { if (typeof v !== 'string' || !ISO.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString() !== v) refuse(f, 'shape'); return v }
export const int = (max, min = 0) => (v, f) => { if (!Number.isSafeInteger(v)) refuse(f, 'type'); if (v < min || v > max) refuse(f, 'range'); return v }
export const list = (v, min, max, f) => { if (!Array.isArray(v)) refuse(f, 'type'); if (v.length < min || v.length > max) refuse(f, 'length'); return v }
// An object with exactly these keys, copied in this order; its values are checked by the caller.
export const exact = (v, keys, f) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) refuse(f, 'type')
  if (Object.keys(v).some((k) => !keys.includes(k))) refuse(f, 'unknown')
  const gone = keys.find((k) => !Object.hasOwn(v, k))
  if (gone !== undefined) refuse(at(f, gone), 'missing')
  return Object.fromEntries(keys.map((k) => [k, v[k]]))
}
export const KINDS = ['decision', 'verification', 'go', 'summary', 'review'], KEYS = 'ABCDEFGHI', SIZES = ['s', 'm', 'l', 'p']
export const MODULES = { text: ['text'], metrics: ['items'], excerpt: ['file', 'where', 'head', 'lines', 'highlight'], list: ['items'], pending: [] }
// Who may recommend or object (A5): gtm, the second reader, or a role of team.md's Roles table.
export function names() {
  const m = (unfenced(small(join(root, 'team.md'))) || '').match(/^## Roles[ \t]*\n([\s\S]*?)(?=^#{1,2} |(?![\s\S]))/m)
  return ['gtm', 'second-reader', ...[...(m ? m[1] : '').matchAll(/^\| ([a-z][a-z0-9-]{0,39}) \|/gm)].map((x) => x[1])]
}
// An excerpt's file (A9): a relative path under the root, segments of [A-Za-z0-9._-] none starting
// with `.`, every folder and the file itself reached through no link; its text, or a refusal.
export function quoted(p, f) {
  if (typeof p !== 'string') refuse(f, 'type')
  const segs = p.split('/')
  if ([...p].length > 200 || !segs.every((x) => /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(x))) refuse(f, 'shape')
  let path = root
  for (const x of segs.slice(0, -1)) { path = join(path, x); if (kind(path) !== 'dir') refuse(f, 'file') }
  let fd = null
  try {
    fd = openSync(join(path, segs[segs.length - 1]), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const st = fstatSync(fd)
    if (!st.isFile() || st.size > 1 << 20) refuse(f, 'file')
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(fd))
  } catch (e) { if (e instanceof Refused) throw e; refuse(f, 'file') } finally { if (fd !== null) try { closeSync(fd) } catch {} }
}
// A module (A8), the card's and the sheet's: one of MODULES' types, exactly its keys.
export function moduleOf(m, f) {
  if (m === null || typeof m !== 'object' || Array.isArray(m)) refuse(f, 'type')
  if (!Object.hasOwn(m, 'type')) refuse(at(f, 'type'), 'missing')
  if (typeof m.type !== 'string' || !Object.hasOwn(MODULES, m.type)) refuse(at(f, 'type'), 'list')
  const q = exact(m, ['type', 'size', 'title', 'src', ...MODULES[m.type]], f)
  if (!SIZES.includes(q.size)) refuse(at(f, 'size'), 'list')
  txt(q.title, 60, at(f, 'title')); txt(q.src, 120, at(f, 'src'))
  if (q.type === 'text') txt(q.text, 600, at(f, 'text'))
  if (q.type === 'metrics') q.items = list(q.items, 1, 6, at(f, 'items')).map((x, j) => {
    const g = `${f}.items[${j}]`, r = exact(x, ['label', 'value', 'note', 'gauge', 'tone'], g)
    txt(r.label, 40, at(g, 'label')); txt(r.value, 20, at(g, 'value')); orNull(r.note, at(g, 'note'), upTo(120))
    if (r.gauge !== null && (typeof r.gauge !== 'number' || !(r.gauge >= 0 && r.gauge <= 1))) refuse(at(g, 'gauge'), 'range')
    if (r.tone !== null) refuse(at(g, 'tone'), 'list')
    return r
  })
  if (q.type === 'list') q.items = list(q.items, 1, 8, at(f, 'items')).map((x, j) => {
    const g = `${f}.items[${j}]`, r = exact(x, ['k', 'v'], g)
    txt(r.k, 40, at(g, 'k')); orNull(r.v, at(g, 'v'), upTo(120))
    return r
  })
  if (q.type === 'excerpt') {
    const body = quoted(q.file, at(f, 'file'))
    txt(q.where, 80, at(f, 'where')); orNull(q.head, at(f, 'head'), upTo(80))
    q.lines = list(q.lines, 1, 8, at(f, 'lines')).map((l, j) => { txt(l, 200, `${f}.lines[${j}]`); if (!body.includes(l)) refuse(`${f}.lines[${j}]`, 'quote'); return l })
    orNull(q.highlight, at(f, 'highlight'), (v, g) => { txt(v, 200, g); if (!body.includes(v)) refuse(g, 'quote'); return v })
  }
  return q
}
// The answer (A11, A12): exactly one of an option key of the card or the owner's words; the full
// shape, as stored, adds `by` (always owner) and `at`. On a v1.1 card the words may hold line
// breaks, 2000 characters at most, and words equal to an option's `message`, or to its `key` in
// any case, once trimmed are recorded as that option.
export const WORDS = /[\x00-\x09\x0b-\x1f\x7f-\x9f\p{Cf}\p{Cs}\u2028\u2029]/u
export function answerOf(v, f, options, stored, v11) {
  const keys = options.map((p) => p.key)
  const a = exact(v, stored ? ['option', 'other', 'by', 'at'] : ['option', 'other'], f)
  if ((a.option === null) === (a.other === null)) refuse(f, 'shape')
  if (a.option !== null && !keys.includes(a.option)) refuse(at(f, 'option'), 'option')
  if (!v11) orNull(a.other, at(f, 'other'), upTo(280))
  else if (a.other !== null) {
    const g = at(f, 'other')
    if (typeof a.other !== 'string') refuse(g, 'type')
    if (!a.other.trim() || WORDS.test(a.other)) refuse(g, 'text')
    if ([...a.other].length > 2000) refuse(g, 'length')
    const w = a.other.trim(), m = stored ? undefined : options.find((p) => p.message === w || p.key.toLowerCase() === w.toLowerCase())
    if (m) { a.option = m.key; a.other = null }
  }
  if (stored) { if (a.by !== 'owner') refuse(at(f, 'by'), 'list'); iso(a.at, at(f, 'at')) }
  return a
}
export const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
// decision.v1.1's lists: a risk's levels, each piece type's file extensions (`lien` an https link)
// and the types whose `apercu` is quoted from their file.
export const RISKS = ['faible', 'moyen', 'eleve'], QUOTABLE = ['tableau', 'texte', 'diff', 'doc']
export const PIECES = { tableau: ['md', 'csv', 'tsv'], texte: ['md', 'txt'], diff: ['diff', 'patch'], image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'],
  video: ['mp4', 'mov', 'm4v', 'webm'], pdf: ['pdf'], doc: ['md', 'txt', 'rtf', 'docx', 'odt'], lien: [] }
export const ext = (x) => (/\.([^./]+)$/.exec(x)?.[1] ?? '').toLowerCase()
// A piece's file: a path relative to the project's top, no empty, `.`, `..` or `.git` segment, no
// backslash, no leading `-`, ending in one of the type's extensions; once every link is resolved, a
// regular file under that top, outside `.git`, with that extension and no execute bit. Returns its
// UTF-8 text when asked (null when it is not UTF-8), else ''.
export function opened(p, exts, f, asked) {
  txt(p, 200, f)
  const segs = p.split('/')
  if (p.includes('\\') || segs[0].startsWith('-') || segs.some((x) => !x || x === '.' || x === '..' || x.toLowerCase() === '.git') || !exts.includes(ext(p))) refuse(f, 'shape')
  if (!repo) refuse(f, 'file')
  let fd = null
  try {
    const top = realpathSync(repo), real = realpathSync(join(top, p)), rel = relative(top, real), parts = rel.split(sep)
    if (!rel || isAbsolute(rel) || parts[0] === '..' || parts.some((x) => x.toLowerCase() === '.git') || !exts.includes(ext(real))) refuse(f, 'file')
    fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const st = fstatSync(fd)
    if (!st.isFile() || st.mode & 0o111 || (asked && st.size > 1 << 20)) refuse(f, 'file')
    if (!asked) return ''
    try { return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(fd)) } catch { return null }
  } catch (e) { if (e instanceof Refused) throw e; refuse(f, 'file') } finally { if (fd !== null) try { closeSync(fd) } catch {} }
}
// A piece: its type, a title, its path (`lien`: an https link with no backslash, user or password),
// whether it is essential, and `apercu`, null or 1 to 10 lines copied word for word from a text
// file. A text piece with no file (`chemin` null, as an error from the conversation) carries its
// lines in `apercu`, required then and quoted from nothing.
export function piece(v, f) {
  const q = exact(v, ['type', 'titre', 'chemin', 'essentielle', 'apercu'], f)
  if (typeof q.type !== 'string' || !Object.hasOwn(PIECES, q.type)) refuse(at(f, 'type'), 'list')
  txt(q.titre, 80, at(f, 'titre'))
  if (typeof q.essentielle !== 'boolean') refuse(at(f, 'essentielle'), 'type')
  if (q.apercu !== null && !QUOTABLE.includes(q.type)) refuse(at(f, 'apercu'), 'type')
  const g = at(f, 'chemin')
  if (q.chemin === null) {
    if (!QUOTABLE.includes(q.type)) refuse(g, 'type')
    if (q.apercu === null) refuse(at(f, 'apercu'), 'missing')
    q.apercu = list(q.apercu, 1, 10, at(f, 'apercu')).map((l, j) => txt(l, 200, `${f}.apercu[${j}]`))
    return q
  }
  if (q.type === 'lien') {
    txt(q.chemin, 500, g)
    let u = null
    try { u = new URL(q.chemin) } catch {}
    if (!q.chemin.startsWith('https://') || /[\s\\]/.test(q.chemin) || !u || u.protocol !== 'https:' || !u.hostname || u.username || u.password) refuse(g, 'shape')
    return q
  }
  const body = opened(q.chemin, PIECES[q.type], g, q.apercu !== null)
  if (q.apercu !== null) q.apercu = list(q.apercu, 1, 10, at(f, 'apercu')).map((l, j) => {
    const h = `${f}.apercu[${j}]`
    txt(l, 200, h)
    if (body === null || !body.includes(l)) refuse(h, 'quote')
    return l
  })
  return q
}
