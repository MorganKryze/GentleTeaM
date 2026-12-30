#!/usr/bin/env node
// Gathers the facts of a run's one-page view (NOW.md) from the GTM root and git, and prints them as
// JSON: breadcrumb parts, task n/N, worktrees, last events, waiting kind, next step, ETA, staleness
// and last change; a pause's phase, handoff and resume command, uncommitted or ignored entries per
// worktree, and with --since the slug's root files changed since a time. Ship's `ci` line (one per
// CI red, templates/runner.md) moves the phase to go, its event the action; read strictly. It reads
// files and runs
// git with argument arrays; it prints no message text: names outside SAFE and unknown shapes print
// `?` and exit 1. It writes nothing but, with --state, <root>/state.json (the same facts for a
// program (v 1, `null` for each unknown) with the plan's steps, the open card from
// reports/<slug>/waiting.json while it passes the decision.v1 check, is of the --waiting kind (and
// task, for a task's card) and is not answered, the branch's place in an approved milestone and its backlog story,
// the mandate's `done when` and `stops for` and the count of the slug's default rulings in the
// ledger; that text is stripped and cut there and never printed), and, with --mandate <slug>
// --copy <file>, the mandate file and its ledger record. Writing the state, it refuses with exit 3
// in a linked worktree, over a tracked file or over a file that is not a JSON object with an
// integer `v`. Every writer refuses with exit 3 too when git cannot answer (a damaged `.git`, an
// unreadable index, git missing): an unread git never reads as "not linked, not tracked".
// With --mandate <slug> it prints only whether that slug's mandate is valid, its source, why not
// and its budget: reports/<slug>/mandate.md when it exists, valid or not, else the plan's
// `## Mandate` section; valid with `- done when: <text>` and `- decides alone: reversible`, each
// key at most once, a budget `<n> min, <n>k tokens` (each n 1 to 999999); other lines ignored; no
// mandate text printed.
// The file counts only with its fingerprint: the slug's last `ruling · mandate: sha256 <hex>`
// ledger line holds the sha256 of its raw bytes, else `fingerprint`. --copy writes both: the given
// file byte for byte by a rename, then that record appended; exit 3 when it cannot write them.
// With --landing <slug> [--proofs <names>] it is the standing go check of /gtm:ship: with
// `git.push: standing` in config.yml and a valid `- standing go:` line in team.md's Gates, a clean
// tree whose changes since the merge base of `git.base` are all in that line's class, and every
// proof the class requires held (`--proofs`: those ship ran green, `gate` and `footprint`), it
// writes reports/<slug>/landing.json {class, head, proofs} by a rename; else it deletes that file.
// It prints {landing, class, head, why, file, proof}, a path only when SAFE; any error in the check
// refuses and deletes; exit 3 in a linked worktree or over a tracked file, a link or a non-file.
// `git.base` counts only as a branch, refs/heads/<base>, and the checkout's branch only when it
// ends in /<slug>. The state's `landing` is that file while its shape is exact and the same check,
// run again, gives the same landing.
// With --card <slug> it is the card writer: the card's content on stdin (at most 64 KiB of UTF-8
// JSON), checked whole against decision.v1 (an allowlist: every key required, nothing else, each
// text, length, number and list checked); it writes reports/<slug>/waiting.json by a rename with
// `v`, `slug`, `asked`, `other.allowed` and `answer` set, or refuses, deleting that file; its line
// adds `asked`, the instant written (null when refused). With --answer <slug> --id <card id>
// --asked <instant> it records the owner's answer ({option, other} on stdin) in that card, refused
// `id` when the file holds another card: another `id`, or the same `id` with another `asked`; or
// changes nothing. Both hold reports/<slug>/waiting.json.lock from the read, or the check, to the
// rename or the delete. Both print one line {written, field, why}: a refused field's path, built
// from the shape's own keys, and a reason from a closed list; never a card's text. Exit 1
// refused; 3 nothing written in a linked worktree or over a tracked file, a link or a non-file.
// decision.v1.1 is a decision.v1 card that holds `tldr`, `v` still 1: 2 to 4 options, each with
// what it implies, the owner's own steps, its risk, the exact message that answers it and the
// steps that follow; a recommendation or a hesitation, never both; pieces under the project's top
// (the repository the root sits in) or https links. The script sets `summary` from `tldr` and
// `recommandation` from `recommendation`. --answer on such a card takes the owner's words, line
// breaks included, at most 2000 characters, and records an option whose `message`, or `key` in any
// case, they equal once trimmed as that option; its line adds `option`, the key recorded or null. A
// piece with no file
// (`chemin` null) carries its lines in `apercu`. `session`, optional, is the waiting session's id:
// a lowercase UUID, else written null with the card, never refused and never printed.
// The project sheet <root>/sheet.json (sheet.v1), only while config.yml's `project.sheet` reads
// `on`: --state then rewrites it by a rename, its fact fields (kind, plan, cost) recomputed and the
// owner fields of a sheet that passes the check kept; a sheet that fails it is left as it is, exit
// 3. With --sheet <root>/sheet.json it is the step: owner fields on stdin (as --card takes a card),
// checked whole against sheet.v1, an allowlist built from decision.v1's pieces, each given field
// replaced, or one line {written, field, why} and nothing written.
// Usage: now-facts.mjs --root <dir> [--slug <s>] [--now <ISO>] [--waiting <kind>[,<task>]]
//        [--running <kind>,<name>,<ISO>[,<worktree>]]... [--since <ISO>]
//        [--state <root>/state.json] [--mandate <slug> [--copy <file>]]
//        [--landing <slug> [--proofs <names>]] [--card <slug> | --answer <slug>]
//        [--sheet <root>/sheet.json] No dependencies.
//
// The code lives in now-facts/, one module per job, each importing only from those above it:
// core (arguments, readers, the facts), mandate, checks (the allowlist checks), lock, card
// (--card, --answer), landing (--landing), state (state.json, --mandate, --copy), sheet (--sheet).
import { opt, cardSlug, root, out, hasUnknown } from './now-facts/core.mjs'
import { mandate } from './now-facts/mandate.mjs'
import { cardFile } from './now-facts/card.mjs'
import { land } from './now-facts/landing.mjs'
import { write, copy } from './now-facts/state.mjs'
import { project, sheet } from './now-facts/sheet.mjs'
import { join, resolve } from 'node:path'

if (opt.sheet !== undefined) process.exit(sheet(true))
if (cardSlug !== undefined) process.exit(cardFile(cardSlug, opt.answer !== undefined))
if (opt.landing !== undefined) process.exit(land(opt.landing))
if (opt.copy !== undefined) process.exit(copy(opt.mandate, resolve(opt.copy)))
if (opt.mandate !== undefined) { const { valid, source, why, budget } = mandate(opt.mandate); console.log(JSON.stringify({ valid, source, why, budget })); process.exit(0) }
// The sheet is rewritten only after the state is, while the switch is on (A2, A7).
const code = (opt.state !== undefined && (write(join(root, 'state.json')) || (project().sheet ? sheet(false) : null))) || (hasUnknown(out) ? 1 : 0)
console.log(JSON.stringify(out, null, 2))
process.exit(code)
