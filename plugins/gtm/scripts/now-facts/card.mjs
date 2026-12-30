// now-facts, card: The decision card: decision.v1 and v1.1 checked whole, --card and --answer, the
// card file written; the owner's words reach the disk before the rename.
import { readSync, statSync, lstatSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync, fsyncSync, mkdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { isatty } from 'node:tty'
import { OPTIONS, git, opt, root, now, slug, facts, small, kind, linkedWhy, trackedWhy } from './core.mjs'
import { mandate } from './mandate.mjs'
import { Refused, refuse, at, txt, orNull, upTo, iso, int, list, exact, KINDS, KEYS, names, moduleOf, answerOf, SESSION, RISKS, piece } from './checks.mjs'
import { lockTake, LOCK, lockFree } from './lock.mjs'

// The session id a card dropped as off its shape, said in the written line.
export let dropped = null
// Card c of slug s checked whole: as stored (the writer's keys in) or as the orchestrator's input
// (any of them given refuses as `set`). Returns a fresh copy, keys in the table's order.
export function decision(c, s, stored) {
  const by = names(), whole = c !== null && typeof c === 'object' && !Array.isArray(c), v11 = whole && Object.hasOwn(c, 'tldr')
  // decision.v1.1's optional `publique`: absent reads as public; only `false` is written.
  const pub = v11 && Object.hasOwn(c, 'publique')
  if (!stored && whole) {
    const given = ['v', 'slug', 'asked', 'answer', ...(v11 ? ['summary', 'recommandation'] : [])].find((k) => Object.hasOwn(c, k))
    if (given) refuse(given, 'set')
    if (c.other && typeof c.other === 'object' && Object.hasOwn(c.other, 'allowed')) refuse('other.allowed', 'set')
    // decision.v1.1: the script writes `summary` and `recommandation` itself (checked below).
    if (v11) c = { ...c, summary: c.tldr, recommandation: null, session: Object.hasOwn(c, 'session') ? c.session : null }
  }
  const o = exact(c, [...(stored ? ['v'] : []), 'id', 'kind', 'moment', ...(stored ? ['slug', 'asked'] : []), 'question', 'summary', 'why', 'criteria',
    'options', 'recommendation', 'objection', 'modules', 'other', ...(v11 ? ['tldr', 'recommandation', 'hesitation', 'assurance', 'doute', 'pieces', 'session', ...(pub ? ['publique'] : [])] : []),
    ...(stored ? ['answer'] : [])], '')
  if (stored) { if (o.v !== 1) refuse('v', 'list'); if (o.slug !== s) refuse('slug', 'list'); iso(o.asked, 'asked') }
  if (typeof o.id !== 'string') refuse('id', 'type')
  if ([...o.id].length > 60 || !o.id.startsWith(`${s}-`) || !/^[A-Za-z0-9-]+$/.test(o.id.slice(s.length + 1))) refuse('id', 'shape')
  if (!KINDS.includes(o.kind)) refuse('kind', 'list')
  // `publique: false` says no option has a public effect: never on a go, nor at moment 4.
  if (pub && o.publique !== false) refuse('publique', 'list')
  if (pub && (o.kind === 'go' || o.moment === 4)) refuse('publique', 'shape')
  if (o.moment !== null) {
    if (!Number.isInteger(o.moment)) refuse('moment', 'type')
    if (o.moment < 1 || o.moment > 4) refuse('moment', 'range')
    if (!mandate(s).valid) refuse('moment', 'mandate')
  }
  txt(o.question, 160, 'question')
  if (v11) {
    txt(o.tldr, 280, 'tldr')
    // At most two sentences: a `.`, `!`, `?` or `…` before a space or the end ends one.
    if ((o.tldr.match(/[.!?…](?=\s|$)/gu) || []).length > 2) refuse('tldr', 'length')
    if (o.summary !== o.tldr) refuse('summary', 'shape')
  }
  for (const k of ['summary', 'why', 'criteria']) orNull(o[k], k, upTo(280))
  o.options = list(o.options, v11 ? 2 : 1, v11 ? 4 : OPTIONS, 'options').map((x, i) => {
    const f = `options[${i}]`, p = exact(x, ['key', 'label', 'proves', 'cost', 'reversible', 'recommendedBy',
      ...(v11 ? ['implique', 'gestes', 'vous', 'risque', 'message', 'suite'] : [])], f)
    if (p.key !== KEYS[i]) refuse(at(f, 'key'), 'order')
    txt(p.label, 60, at(f, 'label'))
    orNull(p.proves, at(f, 'proves'), upTo(200))
    p.cost = orNull(p.cost, at(f, 'cost'), (v, g) => {
      const q = exact(v, ['tokens', 'minutes', 'text'], g)
      orNull(q.tokens, at(g, 'tokens'), int(1e9)); orNull(q.minutes, at(g, 'minutes'), int(1e5)); orNull(q.text, at(g, 'text'), upTo(40))
      return q
    })
    if (![true, false, null].includes(p.reversible)) refuse(at(f, 'reversible'), 'type')
    p.recommendedBy = [...list(p.recommendedBy, 0, 3, at(f, 'recommendedBy'))]
    p.recommendedBy.forEach((n, j) => { if (!by.includes(n) || p.recommendedBy.indexOf(n) !== j) refuse(`${f}.recommendedBy[${j}]`, 'by') })
    if (v11) {
      if (typeof p.reversible !== 'boolean') refuse(at(f, 'reversible'), 'type')
      txt(p.implique, 160, at(f, 'implique'))
      p.gestes = [...list(p.gestes, 0, 3, at(f, 'gestes'))]
      p.gestes.forEach((x, j) => txt(x, 80, `${f}.gestes[${j}]`))
      if (p.gestes.length) txt(p.vous, 200, at(f, 'vous')); else if (p.vous !== null) refuse(at(f, 'vous'), 'shape')
      p.risque = exact(p.risque, ['niveau', 'texte'], at(f, 'risque'))
      if (!RISKS.includes(p.risque.niveau)) refuse(at(f, 'risque.niveau'), 'list')
      txt(p.risque.texte, 160, at(f, 'risque.texte'))
      txt(p.message, 280, at(f, 'message'))
      if (p.message !== p.message.trim()) refuse(at(f, 'message'), 'shape')
      p.suite = list(p.suite, 1, 8, at(f, 'suite')).map((y, j) => {
        const g = `${f}.suite[${j}]`, t = exact(y, ['t', 'vous'], g)
        txt(t.t, 120, at(g, 't'))
        if (typeof t.vous !== 'boolean') refuse(at(g, 'vous'), 'type')
        return t
      })
      // The owner's steps in the suite are the option's gestes, as many.
      if (p.suite.filter((t) => t.vous).length !== p.gestes.length) refuse(at(f, 'suite'), 'shape')
    }
    return p
  })
  // Messages are distinct, and a new card's message never equals another option's key in any
  // case: words that answer the card match one option only. A stored card keeps the older rule.
  if (v11) o.options.forEach((p, i) => { if (o.options.findIndex((q) => q.message === p.message) !== i || (!stored && o.options.some((q) => q !== p && q.key.toLowerCase() === p.message.toLowerCase()))) refuse(`options[${i}].message`, 'shape') })
  const keys = o.options.map((p) => p.key)
  o.recommendation = orNull(o.recommendation, 'recommendation', (v, g) => {
    const r = exact(v, ['by', 'option', 'why', 'costIfWrong'], g)
    if (!by.includes(r.by)) refuse(at(g, 'by'), 'by')
    if (!keys.includes(r.option)) refuse(at(g, 'option'), 'option')
    if (!o.options[keys.indexOf(r.option)].recommendedBy.includes(r.by)) refuse(at(g, 'by'), 'by')
    txt(r.why, 280, at(g, 'why')); txt(r.costIfWrong, 280, at(g, 'costIfWrong'))
    return r
  })
  const gtm = o.options.findIndex((p) => p.recommendedBy.includes('gtm'))
  if (o.recommendation === null && gtm >= 0) refuse(`options[${gtm}].recommendedBy`, 'by')
  o.objection = orNull(o.objection, 'objection', (v, g) => {
    const b = exact(v, ['by', 'prefers', 'text'], g)
    if (!by.includes(b.by)) refuse(at(g, 'by'), 'by')
    if (b.prefers !== null && !keys.includes(b.prefers)) refuse(at(g, 'prefers'), 'option')
    txt(b.text, 280, at(g, 'text'))
    return b
  })
  o.modules = list(o.modules, 0, 4, 'modules').map((m, i) => moduleOf(m, `modules[${i}]`))
  const other = exact(o.other, stored ? ['allowed', 'placeholder'] : ['placeholder'], 'other')
  if (stored && other.allowed !== true) refuse('other.allowed', 'list')
  orNull(other.placeholder, 'other.placeholder', upTo(80))
  o.other = { allowed: true, placeholder: other.placeholder }
  if (v11) {
    o.hesitation = orNull(o.hesitation, 'hesitation', (v, g) => {
      const h = exact(v, ['entre', 'question'], g)
      h.entre = [...list(h.entre, 2, 4, at(g, 'entre'))]
      h.entre.forEach((k, j) => { if (!keys.includes(k) || h.entre.indexOf(k) !== j) refuse(`${g}.entre[${j}]`, 'option') })
      txt(h.question, 160, at(g, 'question'))
      return h
    })
    // A recommendation or a hesitation, never both, never neither.
    if ((o.recommendation === null) === (o.hesitation === null)) refuse('hesitation', 'shape')
    const r = o.recommendation === null ? null : { option: o.recommendation.option, pourquoi: o.recommendation.why }
    if (stored && JSON.stringify(o.recommandation) !== JSON.stringify(r)) refuse('recommandation', 'shape')
    o.recommandation = r
    if (o.assurance !== null && (typeof o.assurance !== 'number' || !(o.assurance >= 0 && o.assurance <= 1))) refuse('assurance', 'range')
    orNull(o.doute, 'doute', upTo(200))
    let essential = 0
    o.pieces = list(o.pieces, 0, 20, 'pieces').map((p, i) => {
      const q = piece(p, `pieces[${i}]`)
      if (q.essentielle && ++essential > 3) refuse(`pieces[${i}].essentielle`, 'range')
      return q
    })
    // The waiting session's id: a lowercase UUID or null; anything else is written null and named
    // on the writer's line, never a refusal.
    if (o.session !== null && (typeof o.session !== 'string' || !SESSION.test(o.session))) { dropped = typeof o.session === 'string' ? 'shape' : 'type'; o.session = null }
  }
  if (stored) o.answer = orNull(o.answer, 'answer', (v, g) => answerOf(v, g, o.options, true, v11))
  return o
}
// The orchestrator's input: at most 64 KiB of UTF-8 JSON on stdin, else undefined. A stdin with
// nothing to read yet (EAGAIN) is waited on 10 ms at a time, not spun on, for 5 s at most; a
// terminal is refused at once. A blocking pipe kept open with nothing on it still waits: the
// session's shell gives an empty stdin, refused at once, when the heredoc is missing.
export function input() {
  if (isatty(0)) return undefined
  const chunks = [], b = Buffer.alloc(1 << 16), idle = new Int32Array(new SharedArrayBuffer(4))
  const end = Date.now() + 5000
  let n = 0
  for (;;) {
    if (Date.now() > end) return undefined
    let r
    try { r = readSync(0, b, 0, b.length, null) } catch (e) { if (e.code === 'EAGAIN') { Atomics.wait(idle, 0, 0, 10); continue } if (e.code === 'EOF') break; return undefined }
    if (r === 0) break
    if ((n += r) > 1 << 16) return undefined
    chunks.push(Buffer.from(b.subarray(0, r)))
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) } catch { return undefined }
}
// --card and --answer (A2, A10 to A13, A16): exit 3 before anything when the card file cannot be
// written safely, the root first: a root that is not a folder already is never made, as git cannot
// tell where it would be; then one line {written, field, why}. A refused card deletes the slug's
// card file; a refused answer changes nothing; any error in the check refuses (`error`).
export function cardFile(s, answering) {
  const no3 = (why) => { console.error(`now-facts.mjs: card not written: ${why}`); return 3 }
  const dir = join(root, 'reports', s), file = join(dir, 'waiting.json')
  let folder = false
  try { folder = statSync(root).isDirectory() } catch {}
  if (!folder) return no3('the root is not a folder')
  { const why = linkedWhy(); if (why) return no3(why) }
  for (const [d, k] of [[join(root, 'reports'), 'dir'], [dir, 'dir'], [file, 'file']]) if (![null, k].includes(kind(d))) return no3(`${relative(root, d)} is not a ${k === 'dir' ? 'folder' : 'file'}`)
  { const why = trackedWhy(relative(root, file)); if (why) return no3(why) }
  const drop = () => { if (!answering && kind(file) === 'file') unlinkSync(file) }
  const stamp = new Date(now).toISOString(), given = input(), lock = `${file}.lock`
  // A card or an answer holds waiting.json.lock, made exclusively, from the read or the check to
  // the rename or the delete, as the sheet step holds sheet.json.lock (the same wait, the same
  // stale reclaim): of two answers at once the second reads the card the first answered and is
  // refused `answered`; an answer after a new card reads that card's id and `asked` and is refused
  // `id`, also when the new card keeps the id. A slug's first card makes its folder first, so it
  // is locked too.
  let ino = null
  if (!answering && kind(dir) === null) try { mkdirSync(dir, { recursive: true }) } catch { return no3('the write failed, the card unchanged') }
  if (kind(dir) === 'dir') {
    for (let tries = 20, reclaims = 1; ; ) {
      try { if ((ino = lockTake(lock)) !== null) break } catch { return no3('the write failed, the card unchanged') }
      if (reclaims && lockFree(lock)) { reclaims--; continue }
      if (--tries === 0) return no3(`waiting.json.lock is held; reclaimed once ${LOCK / 1000} s old, or remove it by hand when no card or answer is being written`)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
  try { return written(s, answering, given, stamp, dir, file, drop, no3) } finally { if (ino !== null) try { if (lstatSync(lock).ino === ino) unlinkSync(lock) } catch {} }
}
export function written(s, answering, given, stamp, dir, file, drop, no3) {
  let c
  try {
    if (given === undefined) refuse('', 'json')
    if (answering) {
      let old = null
      try { old = JSON.parse(small(file)) } catch {}
      if (old === null) refuse('', 'none')
      // The card is matched by id and asked before its pieces are checked: a newer card whose piece
      // changed is refused `id`, never handed again over by a stale answer.
      if (old.id !== opt.id || (typeof old.asked === 'string' && !Number.isNaN(Date.parse(old.asked)) && new Date(old.asked).toISOString() === old.asked && old.asked !== opt.asked)) refuse('id', 'id')
      // A malformed stored `asked` is left to the shape check below.
      c = decision(old, s, true)
      if (c.answer !== null) refuse('answer', 'answered')
      c.answer = { ...answerOf(given, 'answer', c.options, false, Object.hasOwn(c, 'tldr')), by: 'owner', at: stamp }
    } else {
      const { id, kind: k, moment, ...rest } = decision(given, s, false)
      c = { v: 1, id, kind: k, moment, slug: s, asked: stamp, ...rest, answer: null }
    }
  } catch (e) {
    try { drop() } catch { return no3('the old card could not be deleted') }
    console.log(JSON.stringify({ written: false, field: e instanceof Refused ? e.field || '.' : '.', why: e instanceof Refused ? e.why : 'error', ...(answering ? { option: null } : { asked: null }) }))
    return 1
  }
  const tmp = `${file}.${process.pid}.tmp`
  let fd = null, made = false
  try {
    mkdirSync(dir, { recursive: true })
    fd = openSync(tmp, 'wx'); made = true
    writeFileSync(fd, `${JSON.stringify(c, null, 2)}\n`); fsyncSync(fd); closeSync(fd); fd = null
    renameSync(tmp, file)
  } catch {
    if (fd !== null) try { closeSync(fd) } catch {}
    if (made) try { unlinkSync(tmp) } catch {}
    try { drop() } catch {}
    return no3(answering ? 'the write failed, the card unchanged' : 'the write failed, the old card deleted')
  }
  console.log(JSON.stringify({ written: true, field: dropped && 'session', why: dropped, ...(answering ? { option: c.answer.option } : { asked: c.asked }) }))
  return 0
}
