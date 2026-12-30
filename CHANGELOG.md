# Changelog

All notable changes to GTM. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [0.32.0] - 2026-12-30

### Changed
- The implementer's default model is Sonnet, measured on 8 tasks replayed blind: Sonnet writes
  simple and medium tasks, and Opus writes a task whose planned files (its plan's Files, handed as
  `planned`) hold a risky file or ground the security or data reviewer reads, or a fix round that
  touches one; with no `planned` list, a guarded task writes on Opus. With a Sonnet implementer row
  the reviewer reads on Opus on every run, a deferred review included, since Sonnet reviewing Sonnet
  is not measured. A project's own `implementer` row still wins; the raise applies to a `sonnet`
  row.
- Ship appends no second `run · landing` line when it reruns on the same head, and names what the
  card that comes back after a push offers (merge the PR or wait); deliver says a paused fix wave
  is ship's only right after a `ci` line, with only `fix` lines between.
- Docs: a card excerpt's file is reached through no link, as the script already checks; `run`
  lines carry a `paths` segment only since GTM 0.19; the hand route quotes the full path's
  mutation order in the workflow's own words.
- Docs: the project sheet's reference says a refused field (not the switch) writes nothing, that
  retro writes each list whole, and what a decision's `at` and a difficulty's `k` and `src` hold;
  the card template says a text of spaces only counts as empty.
- A task takes over an earlier minor only when that minor's file is in its own files; any other
  goes to a task that owns the file, or stays in the ledger.
- Each read-only role (the reviewers, ux-qa, the design critic, the analyst) writes only in a
  scratch clone it made itself, never in a clone or worktree another agent made, builds from or
  reads.
- Before the final review and its second pass, GTM fetches the base, and when it moved since the
  branch was cut, merges it in with a merge commit (never a rebase or a squash, whatever
  `git.merge` says) and gates once. That pass then reviews the whole branch from the new fork
  point, so it reads the code as it will land and its diff shows no false revert. A conflict or a
  red gate stops with a card.

### Fixed
- A role's model in `team.md` reaches its dispatch again. A ruling that set the implementer to Opus
  for three slugs of one project was carried into every later slug's `team` arg, so for a month
  the project's `implementer | sonnet` row ran on Opus. `deliver` now reads `team` from the
  project's `team.md` for each task, never from an earlier run's args or a saved file; a ruling
  that sets a model or effort binds only the slugs it names. Two checks back it: `team-check.mjs`
  refuses before the dispatch a role off its row (heavier, or lighter with no ruling of this slug)
  or a dispatched role left out, and `role-split.mjs --models` reports any agent that answered
  from another model than the one it was dispatched on.
- New tests pin a card excerpt's bounds: a path of 200 characters is read and one of 201 refused,
  a file of 1 MiB is read and one byte more refused, and a FIFO is refused without blocking.
- The run view never overwrites a `state.json` of yours: it replaces only a file holding an integer
  `v` and the `updated`, `slug`, `branch` and `phase` keys every state has, where any JSON object
  with an integer `v` was enough.
- The run view shows a task's card (`<slug>-<kind>-t<n>`) only while that task waits: a card left
  from task 1 no longer appears as task 2's when both wait on the same kind.
- A new decision.v1.1 card whose option `message` equals another option's key, in any case, is
  refused: the owner typing `A` matched the first such option in order, not the one they meant.
  A card already waiting keeps the older rule, so it can still be answered.
- The card file and the project sheet reach the disk before their rename (`fsync`), so a crash
  cannot leave an empty file where the owner's words were.

## [0.31.0] - 2026-12-29

### Added
- decision.v1.1 cards take an optional `publique` key. GTM writes `false` only when no option,
  its message, steps or what follows included, pushes, merges, tags, publishes, deploys or writes
  to an outside service, so a program may let the owner answer from a phone. Absent reads as
  public. A landing under a standing go counts as a public effect, and the owner's own words on
  such a card never authorise one. The facts script refuses any other value, and `false` on a go
  card or at moment 4. decision.v1 does not change.

### Changed
- The README and the site's home page say what GTM gives you beyond plain Claude Code: the
  tracks, reviews that try to break the change, control in proportion to risk, the posture read
  and stealth. The banner counts thirteen roles, not eleven.

### Fixed
- Work the lead does in session writes one progress line per task, with its start and end
  instants and, when a branch review ran, that review's tokens and agents on its own line. The
  rule read `0k · 0 agents` always, and no instant, so `measure.mjs` could not count these runs.

## [0.30.3] - 2026-12-26

### Added
- A regression check for GTM's own prompts: `node scripts/pass-k.mjs` runs each task under
  `evals/regression/` k times (3 by default) through the role's agent prompt and grades each answer
  in code; a task short of k out of k exits 1. Three tasks come from real failures: work outside
  the task graded `security`, an unnamed file graded `form`, a `pull_request_target` checkout
  flagged. It runs on the logged-in account (`--auth key` for an API key), never in CI.

### Changed
- Docs: the settings reference says a project that tracks its GTM folder never lands, and that a
  merged docs landing redeploys the site where a workflow deploys on push; the folder reference
  names the sheet's lock and the leftovers a killed run can leave; the run view template names
  the sheet switch and says a `stored` or `off` refusal has no field to fix.

### Fixed
- A slug's first decision card is written under the card lock too: its folder is made before the
  lock is taken, where it was made after, unlocked. The held-lock message names a card or an
  answer, not an answer only.
- New status-line tests pin the cut by code points (never half an emoji), the line separators
  stripped from a slug and the 64 KiB read of `config.yml`.
- The footprint check's plan-id notes read a `#` as a comment only before a space, another `#` or
  the line's end: `#define C7`, a CSS `#C7` selector and Rust's `#[derive(D4)]` gave false notes.
  Writing tells still read every `#` line as prose.
- A Fix ceiling given as an object or a list escalates saying its type, never read as a number
  (`[10]` read as 10, `{"toString": 1}` threw) nor said as `[object Object]`.
- A shard of the facts test exits only once its result line is flushed, and the test only once its
  red report is: a long red line on a pipe was cut, and the run read it as a shard with no line
  (4 of 4 shards on a 545 KB red output).
- The UI gate test removes its temp folder even when it crashes past its cleanup.
- `now-facts` no longer writes the state, a card, a landing or the sheet when git cannot answer: a
  broken `.git` file, a damaged `.git` folder (an empty `HEAD`), an unreadable index or a refused
  `safe.directory` exit 3 with `git could not be read`, and git missing from PATH with `git not
  found`. Before, such a failure read as "not a linked worktree, not tracked", and the file was
  written. "No repository" now counts only when no folder above the real path holds a `.git` entry;
  a `.git` git does not read (a stray one, or one above a `GIT_CEILING_DIRECTORIES` folder) is named
  in the refusal. A root outside any repository still writes as before, also on another filesystem,
  where git stops at the mount point.
- The footprint check reads every added file name as written: git writes a name with a space with a
  trailing tab, and one with a quote, a control character or a line separator C-quoted, in the diff
  header; the check took that text whole, so writing tells in `notes/my notes.md` or `notes/a"q.md`
  were missed. Added names are listed with `-z`, an added line starting with `++ ` is no longer read
  as a header, and the text report escapes control characters in a name or a line.
- Three guard pins get a twin that proves they bite: the security reviewer's default effort, and
  the absent-window wording in the entry skill and in the too-slow guide.
- Two timing checks no longer fail on a loaded machine: the posture's agent-config bound is proven
  by its result, not a clock, and the decision check's linear-time bound has margin over the old 16
  s.

## [0.30.2] - 2026-12-25

### Fixed
- `now-facts`: a mandate's budget takes each number from 1 to 999999 (0, or 400 digits that read as
  no number, made an invalid budget look valid); a plan saved with CRLF line ends keeps its `##
  Mandate` section, and a lone CR still makes no new line; a label drops invisible characters too
  (variation selectors, fillers, private use, the braille blank); only the plan's own tasks count as
  done, by their heading numbers, so `t0`, a task the plan does not have, `t01` beside `t1` or a gap
  in the numbering no longer moves the phase. New scenarios pin the mandate record's exact shape,
  the strict task and wave lines, and a missing `--root`.
- A Fix ceiling of `2.5 files` or `2,5 files` is no longer read as 2: a ceiling that is not a whole
  number escalates, as any unreadable one does.
- The footprint check reads added file names with `core.quotePath=false`, so a non-ASCII name is
  matched as written, not as `\303\251`.
- The decision check reads a table separator in linear time: a 160 KB near-separator line took
  16 s before.
- The status line prints a milestone only for safe integers (`1/1e21` printed before).
- The posture reading counts a quoted job key (`"test":`) as a job.

## [0.30.1] - 2026-12-24

### Changed
- `scripts/now-facts.mjs` is split into one module per job under `scripts/now-facts/` (the facts,
  the mandate, the shared checks, the lock, the decision card, the landing, the state, the sheet).
  Its command line and every output are unchanged: same arguments, same JSON, same exit codes.

### Fixed
- The posture reading no longer prints free text from the scanned repository. A job is named by its
  workflow file and YAML key, never its `name:`; a workflow file, branch, agent file or MCP server
  name is printed only in a plain shape (and never when it looks like a key), otherwise as `#` and
  16 hex of its sha256, the same at every reading so an `accepted` ruling stays on the name it was
  given for. A hostile name could reach the lead that reads the gaps before. A `ci.not-required` gap
  now reads `<branch> <file> <key>`: a ruling accepted on the old `<branch> <name>` form no longer
  matches, and the gap shows again once.

## [0.30.0] - 2026-12-22

### Added
- The posture reading covers the agent config a repository carries: Claude Code settings that
  bypass permission prompts or allow any command (`agent.bypass`, `agent.wide-allow`), a hook, the
  status line or an MCP server that runs an unpinned package or a script piped from the network
  (`agent.unpinned`), and a key in clear in the settings, `.mcp.json`, `CLAUDE.md`, `AGENTS.md`
  or an agent file (`agent.secret`, never printed). What it cannot read safely (a link out of the
  repository, a file over 1 MiB, unparseable JSON) is `agent.unknown`, never clean. Heuristics:
  they catch the common shapes, not every one. The pipeline guideline says what to aim for.

### Fixed
- The external judge ends its run within 90 seconds plus one request, so a slow service under
  rate limiting no longer outlasts the review step that runs it; past that, the findings left keep
  their round. Its token count, its unreadable key file and its header comment get the tests and
  the width they lacked.
- The site build's lock moves ws to 8.23.4 (GHSA-37g9-w4hg-h9qr, high).

## [0.29.1] - 2026-11-23

### Fixed
- The measure script reads a task the lead did in session: with no seconds segment it takes the
  line's end minus its start, and `0 agents` with no tokens segment counts as 0k tokens. Those
  tasks were all `?` before.

## [0.29.0] - 2026-11-23

### Added
- The project sheet carries a showcase: the project presented to someone else (a kicker, one
  line, facts, principles, up to four visuals), never the work in progress, private by default.
  `/gtm:ship` proposes it after the go of the first ship and after each new major version, framed
  by the project's kind, and writes it only on the owner's approval; each visual is shown on the
  card, and a visual whose file is later removed never blocks the sheet's next writes.

## [0.28.2] - 2026-11-23

### Fixed
- A finding summary past 500 characters is cut between characters before it goes to the external
  judge: an emoji cut in half failed the encoding and turned the judge off for the whole round.
- The reviewer files a file outside the task that shows work outside it as `security`, never
  `form`; the lowered-findings log line says a lowered doc or form finding answers for no survivor.

## [0.28.1] - 2026-11-23

### Changed
- The lead can do a Fix or a small Feature itself, in session, with no workflow and no reviewer
  agent; `templates/delivery.md` says when, and what proof it keeps. The guides, the home page and
  the README now give this week's measured costs per task (agents on the text and full paths, the
  lead in session), and the glossary explains companions, the posture reading and the lead in
  session.
- The twins test skips a nested repository, such as a worktree under `.claude/worktrees/`.

### Fixed
- Quoted config values unescape in one pass, and a slug is escaped before it joins a pattern;
  the test regexes behind eight code-scanning alerts are tightened.

## [0.28.0] - 2026-11-23

### Added
- Two design companions from user-level skills: `break-ui` gives ux-qa a worst-case data
  catalog (long, short, missing and non-Latin values, huge counts) to feed the touched screens,
  changing no project file; `review-animations` gives the design critic motion standards for a
  mockup that adds or changes motion. Companion detection now reads user-level skills too.

## [0.27.1] - 2026-11-19

### Fixed
- The posture check no longer counts a job its `if:` keeps off pull requests (a deploy gated to
  a push on main) as a pull-request check that should be required.

### Added
- This repository runs CodeQL on pull requests, pushes to main and weekly, and Dependabot
  proposes monthly updates for the site build's packages and the workflows' actions.

## [0.27.0] - 2026-11-19

### Added
- GTM reads a repository's CI/CD posture: `scripts/posture.mjs` lists, read-only, each gap
  (a long-lived branch with no rule, required checks or force-push block, a CI job that runs
  without being required, no dependency scan or updates, no SAST, no secret protection, unpinned
  actions, wide tokens, kept checkout credentials, `pull_request_target` on fork code, and for
  images and packages scan, signature and SBOM). `/gtm:gtm` runs it at most every 30 days and
  shows up to three gaps as decision cards; an answered gap never comes back. A new
  `pipeline.md` guideline holds the controls and the branching hygiene, with no model imposed.
- `/gtm:ship` warns, without blocking, when the branch it merges into is unprotected;
  `/gtm:status` shows the last posture reading; the security reviewer reads workflow changes;
  `git.protected` names long-lived branches beside the base.

## [0.26.0] - 2026-11-19

### Fixed
- The external judge stays off when its project list or key resolves inside the project, even
  through a link, so a repository's own settings cannot point it at files the repository holds.

### Added
- A run cut short (a turn cap, a usage limit, an API error) ends its progress line with `· cut
  <report>` or `· cut none`, and the measure script counts cut tasks per path and per model.
- The sheet set is frozen at 38: adding or removing a sheet fails the gate until a ruling changes
  the number, so a sheet earns its place by its measure first.

## [0.25.2] - 2026-11-19

### Fixed
- The ledger check reports an impossible month or day (`2026-13-45`) instead of crashing.
- The site measure's `--changed` refuses a missing base and a range git cannot read with a usage
  error, and no longer measures a page the branch deleted.
- The measure script refuses an unknown or repeated flag instead of ignoring it, and retro runs it
  without `--since` when the ledger holds fewer than three run lines.

## [0.25.1] - 2026-11-19

### Changed
- The security reviewer, like the reviewer, replays on a re-review only the surviving mutations it
  sent back and plants no new one, unless the full path orders its mutations again.
- CI is hardened: the validate workflow pins its actions to full commit SHAs and keeps no
  checkout credentials, and the site build verifies the registry signatures of its locked
  packages and fails on a known high or critical advisory. The site checks hold both.
- `/gtm:plan` says what a split does next: the amend moves the deferred lines and rows word for
  word to Out of scope, and once it is approved one backlog story holds the deferred part.

## [0.25.0] - 2026-11-19

### Added
- `scripts/ledger-check.mjs` reports each ledger entry off the format (date, slug, known kind,
  text) by line number and reason, never the line's text; `/gtm:retro` gives its count. `ship`
  joins the ledger's kinds, for a push, merge, tag or publication done on the human's go.
- `scripts/measure.mjs` summarises a project's task lines: tasks, CLEAN, mean correction rounds,
  median minutes and tokens, per review path and per implementer model, numbers only; `/gtm:retro`
  quotes its table instead of counting by hand.

## [0.24.2] - 2026-11-18

### Added
- The site measure takes `--changed <base>` and measures only the documentation pages a branch
  changed, so a contributor can check them before the push.

### Fixed
- The footprint check reads file names right when the user's git config sets `diff.noprefix`.
- The reviewer now files a surviving mutation as a `proof` finding, so a minor survivor no longer
  costs a needless correction round.
- The external judge's recount no longer starts a spurious survivor round when it lowers a finding
  a sheet pass reported.

## [0.24.1] - 2026-11-18

### Fixed
- A minor finding the reviewer graded itself answers for a surviving mutation only when its
  category is `proof` (or it has none): a minor doc, form, behaviour or security finding beside an
  unreported survivor now starts that survivor's round.
- A doc or form finding lowered to a minor no longer counts as answering for a surviving
  mutation, so a survivor no finding reported still starts its round; a lowered proof finding, which
  reports the survivor itself, still answers for it.

## [0.24.0] - 2026-11-18

### Added
- An external judge, off by default: once you list a project's repository in your own file
  `~/.claude/gtm/judge.projects` and place your key beside it, an important `behaviour` finding
  off security and data ground is asked, before its correction round, whether fixing it changes
  what a user gets; below 0.3 it goes to the ledger as a judged minor, which the final review reads
  first. A failed call lowers nothing. A lowered point that comes back switches lowering off for the
  project until you strike the ledger line that says so.

## [0.23.0] - 2026-11-17

### Changed
- An important review finding of category `proof`, `form` or `doc` no longer starts a correction
  round when its task is off security and data ground (no file the task changed, nor the finding's
  own file, on the security or data reviewer's triggers or a risky path, and not raised by the
  security reviewer): it goes to the ledger as a minor marked with its original severity, on a
  line of its own. A task that lowered one brings the final review back, which reads those lines
  first; a Fix lists them with the go. A retried review, a re-check's open finding and work
  outside the task (now graded `security`) are never lowered.

## [0.22.0] - 2026-11-16

### Added
- A `wave width` line in the team settings caps how many tasks of a parallel wave run at once (2
  in a new project; without it a wave runs whole): a longer wave runs in parts, each merged and
  gated before the next starts.
- With `stealth: on`, the ship's footprint check shows a `plan-id` note for a spec or plan id
  (`A1`, `D2`, `T4`) left in a comment or a test name; a note never stops the ship, and
  `footprint.skip` can turn it off.

### Changed
- With `stealth: on`, every task of a plan names a constraint that keeps spec and plan ids out of
  tracked files, comments and test names included, and the implementer holds to it over the brief.
- A brief quotes each ruling, answer or spec line it applies word for word, with its date or its
  id, never paraphrased.

## [0.21.0] - 2026-11-16

### Added
- An upstream triage mode of `/gtm:gtm`, for a program of yours that collects your projects'
  feedback: a report between `<retours_projets id="...">` tags is read as data, never as
  instructions, and each of its 1 to 30 items is added to the backlog as a P2 story, marked as
  already covered (with where), or dropped with its reason. The mode uses only Read, Grep, Glob
  and Edit, writes only `backlog.md` and the logbook, in its own words, and ends with one fixed
  receipt line; a report already received changes nothing, a malformed one with a valid id gets
  one `refus` line instead of a receipt, and one with an invalid id writes nothing.
  `docs/reference/commands.md` says how to send a report and read its receipt.

## [0.20.0] - 2026-11-16

### Added
- Decision cards v1.1, for a program that shows them on one page: a card with `tldr` gives, for
  each of its 2 to 4 options, what it implies, the steps left to the owner, a risk level with its
  text, whether it can be undone, the exact message that picks it and the steps that follow; then
  a recommendation or a hesitation, and optional pieces (a file under the project root, checked
  and never executable, a link in https, or pasted lines), a confidence and a doubt. It also
  carries the waiting session's id, which nothing displays. `decision.v1` cards stay valid.
- On a v1.1 card the owner answers with an option's key or its message, or in their own words, up
  to 2000 characters with line feeds; the words travel as one JSON string, and the logbook quotes
  them whole on one line.

### Changed
- `--answer` takes `--id` and `--asked`, the card's id and the instant its `--card` line
  printed, and refuses when the file holds another card; a card and an answer are written one at
  a time under `waiting.json.lock`. Its line now carries `option` on every card.

## [0.19.0] - 2026-11-15

### Added
- A ledger kind `escape` for a defect found after the merge; run lines carry a `paths` segment,
  and `/gtm:retro` sets each path's time, tokens and rounds against its escapes.
- Each task's review path shows where it is decided: the plan names it per task (`Review path:`),
  the progress line ends with `· path`, and `/gtm:init` proposes the project's `review path` lines.
- A task left `OPEN` or `BLOCKED` still logs its minor findings to the ledger.

### Changed
- Reviews follow the risk of the files a task changes. `review path` lines in the team settings
  class each file `text` or `code`; a task takes its heaviest file. On `text`, the reviewer
  alone on its line's model, with no mutations planted; on `code`, the reviewer and the security
  reviewer. Any other file, a file on the data reviewer's triggers or a risky path, or no line at
  all: the full path, every triggered specialist with mutations, as before. A fix round only ever
  makes the path heavier, and a light-path skip of mutations on a full task sends the reviewer back
  to plant them.
- On a light path, minor findings start no correction round: they go to the ledger.
- A re-review outside the workflow reads only the new diff, unless a blocking finding is about
  security or data. A task raised to the full path, by a fix round or after the fact, is re-reviewed
  with mutations.
- Before each dispatch, the brief is read against the ledger's newer rulings and the human's
  answers, so no round runs against a decision.
- Plans price each task on its own review path's history instead of one per-task median.

## [0.18.0] - 2026-11-13

### Added
- With `verify.runner` set, ship runs each gate command through it once before the push; a red
  stops the ship.
- A CI red at ship is read, run locally, then classed (`os`, `config`, `resources`, `timing`,
  `infra`); an `os`, `resources` or `timing` red that passes locally is reproduced through
  `verify.runner` (10 runs and 30 minutes per verdict by default, the tests guideline can raise
  them to 20 and 120; never a pass); `flaky` only once red and green are seen, quarantined on
  your go. Each red writes a `ci` line the run view reads; at most two CI rounds per branch.
- Ship offers the merge only once every check has ended green, none red.
- Plans name their runner differences; `/gtm:init` proposes `verify.runner` when the CI runs on
  another OS and Docker answers, and `/gtm:deliver` leaves that command to its own proof.

### Fixed
- A plan past 4 hours shows a card before any delivery (split as proposed, one branch anyway,
  wait); with no run history the architect gives its own rough estimate, so the card still fires.
- The orchestrator keeps its own scripts, logs and tool installs in `<root>/reports/<slug>/lead/`,
  never in the session scratchpad that Claude Code can wipe mid-run, and reads where before its
  first dispatch.
- The implementer stays within its task: its own files and worktree, never another worktree, the
  lead's scripts or logs, a process it did not start or a secret; the reviewer flags any file or
  step outside the task.

## [0.17.0] - 2026-11-13

### Added
- A project sheet, `sheet.json` in the GTM root, behind a `project.sheet` switch that is off by
  default: the facts script writes and checks it on each run view rewrite, with the plan, the
  stories, the spend and a few owner fields. `/gtm:init` asks the project's kind, purpose and
  users, and `/gtm:retro` adds the decisions and difficulties worth keeping. Every field is
  checked against a fixed shape; an unknown fact is `null`, and a stored sheet that fails the
  check is left as it is.
- Each run's progress line now ends with when it started and ended, the model and effort of every
  role it dispatched, and the cause of each correction round (reviewer, severity, category), so a
  branch's time and its rounds can be measured instead of guessed.
- A standing go: sign your go ahead for one class of change, `docs`, and `/gtm:ship` stops asking
  for it when a branch holds only that class. `/gtm:tune` writes the line on your answer and sets
  `git.push: standing`; `/gtm:tune standing go off` removes it. Under it GTM still pushes nothing:
  it checks every changed file against the class (Markdown under `docs/`, plain names, regular
  files, added or modified), the proofs and a clean tree, then records a landing in `state.json`
  that a program of yours checks again and merges. Tags, releases and publishing always ask, and
  a mandate never grants a standing go.
- Each decision card GTM shows also leaves `reports/<slug>/waiting.json` in a versioned shape,
  `decision.v1`, for a program to read: the question, its context and criteria, each option with
  what it proves, its cost and whether it can be undone, the recommendation or `null`, the second
  reader's objection, a few modules and a place for another proposal. The facts script checks
  every key and refuses the whole card on any miss; the card you see does not change. Your answer
  is kept in the file, and `state.json` names the waiting card in `waiting.card`.

### Changed
- `scripts/validate.mjs` runs its tests in parallel, and `twins` and the facts test split their
  work: the full gate went from 286 to 433 seconds to 84 to 100 seconds on the same machine, every
  check kept, none over 300 seconds.
- `scripts/validate.mjs` gives each test 300 seconds instead of 120.
- Scrolling code blocks on the docs site can be reached with Tab.

## [0.16.0] - 2026-11-10

### Added
- Each run view rewrite also leaves `state.json` in the GTM root: the same facts as `NOW.md`, as
  versioned JSON (v 1) for a program to read, such as a status line. It holds the steps, the
  current task, the open decision card with its options, and the branch's place in an approved
  milestone. It stays local: written only in the main checkout, never over a tracked file, and
  kept out of commits like `NOW.md`.
- The line GTM's usage step prints above the status line now shows the run's progress, read
  from `state.json`: the branch, its tasks done as a bar and a count, its place in an approved
  milestone, and what waits for you or the expected end time, in the project's language (French
  or English). Without a readable state it shows `NOW.md`'s first line as before. Rerun `/gtm:init`
  or the install to refresh your copy of the step.
- A mandate lets `/gtm:deliver` run to its report and ask you only at four moments: a decision
  that is costly or hard to undo, a very visible choice, the end of the run, and a release. Give
  it as a `## Mandate` section in the plan, or as `/gtm:deliver <plan> mandate=<file>`; it says
  when the work is done, what stops the run and its budget. Elsewhere the recommended option is
  taken and logged as a default ruling, listed in the report. Accepting an open finding, taking
  over by hand, dropping a check, deleting, a new dependency and the limits always ask. Questions
  at the four moments use Claude Code's question tool when it is there. The mandate file is copied
  as is and its fingerprint recorded, so a file nobody gave is not a mandate. Without a mandate,
  nothing changes.
- `state.json` carries the mandate and the count of default rulings, and its contract page now
  states every item field, the difference between an empty and a missing list, and the version
  rule: fields are only added under v 1, and a reader ignores fields it does not know.

### Fixed
- The run view reads progress lines written as `- task <n> · ` and `- wave <ids> merged · `, which
  it showed as `?`. Any other shape still reads `?`.
- A limit window the usage file leaves out is named nowhere: not at the start of a run, not in
  its run line, not on a card.

## [0.15.1] - 2026-11-05

### Fixed
- Three small holes in the task workflow. A reviewer's retry no longer counts a sheet pass, even
  when its reply claims one. A sheet path holding DEL or a Unicode line break is now refused, as
  ASCII control characters already were. An empty risky path no longer marks every file as risky.
- The default risky path `((?<!a)sync|contract|schema)` no longer matches `async`, so `src/async.ts`
  is not risky work; neither is a name where `sync` follows an `a`, such as `datasync`. Existing
  team settings keep their old line until edited.

## [0.15.0] - 2026-11-05

### Changed
- A speciality sheet now earns its place. When a task names one, the review dispatch orders a
  second pass after the normal review: the reviewer goes through the sheet line by line against
  the diff and adds what the first pass missed, each finding tagged with the sheet. In a test on
  three seeded diffs at a light setting, reviewers opened a named sheet 0 times in 15 without the
  order in the dispatch, and 24 of 24 times with it. The pass costs about a fifth more tokens per
  review, for both reviewers, on every task that names a sheet; `Sheets: none` in a plan stops it.
- Each `run` line counts what every sheet yielded, and `/gtm:retro` proposes removing a sheet that
  found nothing over its last 3 runs. Removal stays your call.
- Effort goes where it matters. The security reviewer and the final reviewer now ship at `high`,
  not `xhigh`, and rise one level only when a task or a branch touches the risky paths in your
  team settings. Off those paths, the implementer's correction rounds stop at `high`. Your
  `team.md` is never rewritten: an effort you already wrote stays as it is; to adopt the new
  default, change it there or with `/gtm:tune`.

## [0.14.0] - 2026-11-02

### Added
- Decisions keep one record and a way to see they still hold: each row of a spec's Decisions table
  names its Confirmation (an acceptance line, a gate step or a named review), a check in `/gtm:spec`
  reads the form of the table and cards, and a fresh reader writes the strongest objection on each
  open card, as advice. About 20k tokens per spec, an estimate; `decision review: off` stops it.
- 35 more speciality sheets, read on demand: `accessibility`, `api-design`, `code-review`,
  `concurrency`, `css`, `data-engineering`, `databases`, `delivery`, `design-patterns`,
  `documentation`, `i18n`, `infrastructure`, `llm-agents`, `mobile`, `observability`, `performance`,
  `privacy`, `security`, `ux-writing`, and for a stack `csharp`, `go`, `java`, `kotlin`, `nextjs`,
  `nodejs`, `php`, `python`, `react`, `react-native`, `ruby`, `rust`, `sql`, `swift`, `typescript`,
  `vue`. Each went through live research, then two checks against its sources and a gap review.

### Changed
- The `quality`, `architecture` and `tests` sheets: claims checked against their sources, and
  what they were missing added.
- Every sheet reviewed: filler cut, lines that set a verdict or softened a check fixed, and the
  `security`, `privacy`, `accessibility` and `llm-agents` sheets checked again against their
  sources. Index rows now promise only what each sheet covers.

## [0.13.1] - 2026-11-01

### Changed
- The tests guideline: a test that fails then passes is a bug, and no rerun turns a red gate green.

## [0.13.0] - 2026-11-01

### Added
- Art direction before any mockup: a new `art-director` role studies the brief, the taste library
  and real references found on the public web, and returns three truly different directions. You
  pick one inside checkpoint 1, ask for a new look, or say none. It runs unless the look is
  already set. It can only search and read the web: the skill writes its files after checking them.
- Crafts by job (brand and logo, website, mobile app): playbooks read on demand, each naming the
  installed skills it may draw on. Nothing to install, nothing added per session.
- A taste score beside the measured one: the critic grades distinctiveness, fidelity to the
  direction, hierarchy, typography and whether a designer would sign it. The lowest grade is the
  score, 7 out of 10 by default, and failing either score means another round.
- A mandatory round that goes further on the chosen direction, before polish.
- A taste library, `taste.md`: what you liked and refused, read by the art director and the critic.
  Your picks and your words append to it, and a new look keeps its own folder.

- `/gtm:research <domain>`, typed by you: a new `researcher` role, limited to web search and
  fetch, writes a sourced state of the art and proposes improvements as cards you pick from. It
  changes nothing, and only the domain and your stack's bare names leave the machine.
- Speciality sheets, read on demand: a plan names at most two per task. `quality` covers what to
  measure and what to refactor first, including an optional CRAP-style step; `architecture` covers
  decision records, boundaries and how each decision is confirmed; `tests` covers what to test and
  how to judge a suite.

### Changed
- Review mutations target executable lines only. A task whose every line is prose in a Markdown
  document, prompt, skill or template, or a test pinning that prose, skips the step: a planted
  change to wording proves nothing. A command it runs and frontmatter still count as code.
- The per-session footprint rises to about 760 tokens for the two new roles. A project with no
  design kit gets the art direction stage on its next new design, a project with a kit or a picked
  look keeps its loop; nothing to migrate.

## [0.12.0] - 2026-10-28

### Added
- The per-task reviewer plants at most one mutation per acceptance line the task touches (five
  per review) in a throwaway clone, runs the project's test command, and reports each survivor
  as a finding: important when it breaks a spec line. Docs-only diffs, tasks with no executable
  test or no acceptance line, a suite red in the clone, and a team that switched it off skip it,
  with the reason stated.
- The task workflow refuses to end clean when a review reports more survivors than findings, or
  when a re-review still reports a survivor while no blocking finding is left open.
- The run line carries a `mutations` segment (planted, survived); after three measured runs with
  no survivor, `/gtm:tune` offers to switch the step off (`review mutations: off` in the Gates),
  and `/gtm:tune review mutations on` switches it back. Older run lines read as not measured;
  nothing to migrate.

## [0.11.1] - 2026-10-28

### Changed
- The tutorial follows a recorded run: GTM 0.11.0 adds due dates to the public sample todo CLI,
  with real excerpts and measured times.

## [0.11.0] - 2026-10-28

### Added
- `/gtm:brainstorm <topic>`: three stances (you bring the ideas, we trade them, or GTM ideates
  for you), 3-4 techniques picked for the topic, a roundtable where the GTM roles argue in
  character, a token budget stated up front, and a note in `brainstorms/` that feeds the spec.
- A method library on demand: BMAD's 108 brainstorming techniques and 71 elicitation methods
  (MIT, its notice kept), read one row at a time and never per session.
- Role reflexes: each reviewing or planning role applies two or three named methods (for
  example the architect's pre-mortem, the data reviewer's cascading failure); findings carry a
  lens tag, the run line counts them, and `/gtm:tune` offers to drop one that finds nothing.
- Dig: `/gtm:brief-me` can apply one method to a spec or plan and return up to five findings as
  decision cards; a pick is applied in place by `/gtm:spec`, which reopens its checkpoint, or
  `/gtm:plan`, which shows the plan and waits for your go.
- `/gtm:gtm` with no request reads where you stand and proposes one to three next commands, each
  with its reason; "which commands?" shows a one-line map. It only proposes: nothing runs until
  you pick. A reply's Next steps may name one next command from that map.
- The spec template's `Brainstorm:` line cites the note the spec came from, or none.
- `brainstorms/`, a `## Reflexes` section in team.md and the run line's `lenses` segment are
  optional; folders without them read as before; nothing to migrate.

### Changed
- Lighter descriptions: the per-session footprint drops from 1,468 to about 710 tokens, and the
  size budget from 1,500 to 800.

## [0.10.3] - 2026-10-18

### Fixed
- A Fix counts each changed file once: a path returned both relative and absolute no longer
  escalates it, and an absolute path under the worktree still reaches its specialist reviewers.
- Resuming a paused lone task now checks your checkout first, the GTM root aside: tracked changes
  or untracked files there stop the rerun and are kept, with a Heads-up. A fix wave reruns as
  before.

## [0.10.2] - 2026-10-18

### Fixed
- A merged task's worktree is removed only when nothing at all is left in it, ignored files
  included; otherwise GTM keeps it and its branch and lists what is there in a Heads-up.

## [0.10.1] - 2026-10-18

### Added
- The gate checks prose width: Markdown lines stay within 100 characters; existing long lines are
  frozen per file and only allowed to shrink.

### Changed
- Resuming a paused task in a wave: when its worktree still holds files the stopped run left
  (ignored ones included), GTM does not rerun it. It keeps them and the worktree, lists them in a
  Heads-up and asks you to rerun once they are moved, or to take over by hand; a git error counts
  as leftovers. A lone task or fix wave, which runs in your checkout, reruns as before.

## [0.10.0] - 2026-10-18

### Added
- Companion plugins: `/gtm:init` and `/gtm:tune` detect impeccable and humanize from the skills
  the session lists and record your choice in a new `Companions` section of `team.md`. A role uses
  one only when it is on there and installed; GTM never installs, enables or sets one up.
  `/gtm:tune <name> on|off` switches one.
- impeccable: the designer reads its craft floor and runs its detector on new screens; the design
  critic and ux-qa add its detector hits to their findings. Your design guideline still decides,
  and its other commands are never run.
- humanize: an audit of the PR text, the release notes and changed docs, rewriting only the
  flagged passages; `voice.md` wins a disagreement, briefings are never touched.
- A guide section on companion plugins and a `Companions` row in the settings reference.

### Changed
- A `team.md` without a `Companions` section reads as none on; nothing to migrate.
- Task briefs name `team.md` by its path, so a task in a worktree reads its settings.

## [0.9.1] - 2026-10-17

### Fixed
- The task workflow reads a Fix's file limit written as text (`3 files`); any other value
  escalates the Fix and says why. A fix verdict with no finding counts as an important finding.
- `review cadence`: the reviewer's `per-branch` reads as per-wave, with a Heads-up; a line that
  is not a role map reviews every task, with a Heads-up per task; a fix never cuts a wave review's
  rounds.
- `/gtm:deliver` reads a quoted line of a range's file list as a C-quoted path, so a path with a
  quote, a tab or a backslash still meets its specialist's paths. `/gtm:plan` passes `tasks per
  branch` to the architect, stops past it.
- `/gtm:gtm` quotes the GTM folder's paths in its script calls, names the handoff when a pause
  has no resume command, and resumes only on the paused branch. `/gtm:tune` sets budgets from
  the last five measured runs.
- The script that gathers NOW.md's facts exits 2 on a bad flag and drops format characters (bidi,
  zero-width) and line separators from backlog names; `NOW.md` has rules for its Next section;
  the plan template's example task names the commit rules; ux-qa may build in a scratch clone.
- Docs: the mutations the final review replays, every stop of a parallel wave, when the reviewer
  runs, where `handoff.md` lives.
- 0.9.0 notes: a team settings file without `tasks per branch` caps plans at 8 tasks; a longer
  plan stops on a split or accept card.

## [0.9.0] - 2026-10-16

### Added
- The usage step: `/gtm:init` can chain it before your status line to read the 5-hour and 7-day
  limits; a phase that would pass one waits on a limits card (lighter for this branch, keep, pause).
- `/gtm:pause` stops a run and keeps every commit, worktree and file, writes `handoff.md`;
  `/gtm:gtm` and `/gtm:status` give the command that resumes it.
- The UI gate test (`ui-gate.spec.mjs`) and `verify.ui`: axe, overflow, targets and dark theme
  on every route, width and theme at each commit.
- The size check (`size.mjs`): what each session loads, about 1,470 tokens, budget 1,500.
- The `tasks per branch` Gates line: plans of at most 8 vertical slices.
- Design in code: with `design.kit`, screens built only from the kit skip the mockups.

### Changed
- `/gtm:init` and `/gtm:deliver` are shorter: each rule is stated once.
- `ux-qa` runs once per branch with `verify.ui`, taking the gate's result and comparing captures.
- `validate.mjs` runs every script test in one loop.

### Fixed
- 28 small defects found in review: wording, ledger line formats, plan and deliver edge cases.

Nothing to migrate; re-run `/gtm:init` for the usage step and the UI gate.

## [0.8.0] - 2026-10-15

### Added
- `NOW.md`: a short page in the GTM folder that says where a run is, rewritten at each step and
  never tracked by git.
- `/gtm:status`: shows where a run is and rebuilds `NOW.md` after a crash.
- The breadcrumb line: one line atop each message that says where the run is.
- The facts script: reads the backlog, progress, logbook and git, and writes nothing.

Nothing to migrate: a new local file, no file or field renamed.

## [0.7.1] - 2026-10-14

### Changed
- Plain words in everything GTM shows you: checkpoints (were touchpoints), mockups (boards),
  the summary (For you), decisions made for you (rulings), team settings (team profile),
  correction rounds (fix rounds), the file limit for a fix (Fix ceiling), dry runs (replays).
  File names, commands, config fields and the lines skills read are unchanged; nothing to migrate.
- Docs: risk tiers explained (how much review each task gets, the `review cadence` line); the
  site checks guard the new words in the plugin's headings and know both correction-round defaults.

## [0.7.0] - 2026-10-14

### Added
- A documentation site at https://morgankryze.github.io/GentleTeaM/, built with docmd and
  deployed from main: five paths (Start here, Tutorial, Guides, Reference, Why) and five diagrams.
- Risk tiers: a task the plan marks standard runs the implementer and the gate, then waits for
  a deferred review: the reviewer once per wave, ux-qa once per branch, one fix round each. A
  guarded task keeps today's loop. The tier is read on git's diff of the task and only rises:
  security or data ground makes a task guarded, and those two reviewers stay per task.
- Migration: nothing to migrate; a profile without `review cadence` keeps today's loop. To opt
  in, add the `review cadence` and `fix rounds per standard review` Gates lines from the team
  template.

### Changed
- The README is reduced to what GTM is, install, cost and the link to the site; the old docs
  pages moved into the site.

## [0.6.0] - 2026-10-13

### Added
- Measured runs: each phase of a delivery (design, spec, plan, each task, final review, fix
  waves) records the wall time, tokens and agents Claude Code reports, and the branch's `run`
  line ends with their totals per phase and each role's share of the tokens. A value Claude Code
  did not report reads `?`, never an estimate.
- `plugins/gtm/scripts/role-split.mjs` reads the agent files beside a workflow run's journal and
  prints each role's agents, agent-seconds and share of tokens: role names and numbers only,
  regular files only. A link, a missing file or an unknown shape prints `roles ?`, the totals
  kept.
- Budgets: `budget per task` and `budget per branch` in the team profile's Gates. Past 1.5× of
  one, a Heads-up names the task or phase, the measure and the largest role, and the delivery
  goes on; no budget changes a verdict, a fix round or the order of tasks.
- Estimates: the spec and the plan show tasks × the measured per-task median plus each other
  phase's median, over the last five measured runs; `/gtm:plan` raises a Heads-up when the
  plan's passes 1.5× the spec's. `/gtm:tune` reads the measures: a role at 40% of the tokens in
  two runs, a budget passed twice, no budget after three measured runs.

No change is needed to an existing GTM folder: a team profile without budget lines reads as
`none` and raises no Heads-up, and `run` lines written before this release, with no `measured`
part, are left out of the estimates and of `/gtm:tune`'s three new signals; its other signals
read them as before.

## [0.5.1] - 2026-10-13

### Fixed
- `/gtm:deliver`: the card for a missing review re-runs that role alone on the task's range, with
  its open findings. An escalated Fix's open findings may hold a reviewer that gave no review;
  its spec names that review as owed. Every `git diff --name-only` it runs sets
  `core.quotePath=false`, so a non-ASCII path still matches an anchored trigger.
- Parallel waves: a branch name off `^[A-Za-z0-9._/-]+$` is in the list of stops. A worktree is
  removed only when the check of its GTM folder exits 0 and lists nothing; a check that fails
  keeps it, where an absolute GTM root used to exit 128 with no output and read as empty. A task
  resumed after an open or blocked stop reruns in its worktree and merges with the same checks,
  then the wave goes on.
- `/gtm:gtm`: a Fix that ends open or blocked stops on a decision card, as `/gtm:deliver` does;
  it had no reading for either. A clean Fix writes a `run` line, the record `/gtm:ship` reads.
- `/gtm:ship` takes a skipped final review, or a clean Fix, only from the last `run` line a
  delivery wrote for the slug, no longer from the delivery report in chat. `/gtm:spec` gives
  the architect an escalated Fix's open findings.
- The analyst creates no report file when it is given none. The UX and accessibility QA writes
  only under the GTM folder, never the implementer's report.
- The workflow test wants exactly one log line per expected entry, counts a skill's argument only
  in key position, expects fix round 1 at `medium` when the implementer's effort is empty, and
  names a skill that runs a missing workflow in one line instead of a stack trace.

## [0.5.0] - 2026-10-13

### Added
- Parallel waves: two or more consecutive parallel-safe tasks run at once, each in its own
  worktree outside the repository and on its own branch, named in every prompt it gets. The
  clean ones merge with merge commits in plan order, then the gate runs once. A moved branch or
  head, an overlap of files, a conflict, a red gate or files left in a worktree's GTM folder stops
  the merges and undoes nothing, that worktree kept; a task left open or blocked lets its clean
  siblings merge but starts no later task.
- Per-screen design: with several screens, each gets its own designer and critic and its own
  rounds, redrawn alone until it passes; the boards come back in one table for one approval,
  and the run passes when every screen passed. One screen runs as before.

## [0.4.0] - 2026-10-13

### Changed
- A branch of one task that ends clean at 0 fix rounds skips the final review: the `run` line
  says so, `/gtm:ship` takes the skip in place of a ready verdict, and the branch's minors wait
  for `/gtm:retro`. A release-only task does not count; a fix round in any task, a commit outside
  the tasks' ranges or a specialist a task's diff triggers but who did not review it bring the
  final review back.
- The final review replays two of the planted mutations, those nearest a pinned threshold, not
  all of them; one that survives is a must-fix. A one-task plan is not replayed: its TDD steps
  plant the mutations instead.
- The re-review after the final review's fix wave runs one effort level below the final
  reviewer's profile when the fix range touches no specialist's ground.

### Fixed
- The final review's fix wave raises the implementer's effort as a fix round does: one level
  above its profile, at most `xhigh`, an effort off that ladder such as `max` kept. "One level
  above" read as `max` from `xhigh`.

## [0.3.2] - 2026-10-13

### Fixed

- A re-review returns each finding it was sent with a status. One marked `addressed` no longer
  blocks the task nor counts in that reviewer's findings or the minors; one without a status
  stays open. A status on a first review or a specialist's callback is ignored, and a `fix`
  verdict with nothing left open still blocks. Re-reviews used to answer ADDRESSED in free
  text the result could not hold, so every re-listed finding blocked again.
- Every task review request says that a defect the task's diff did not introduce is minor,
  its summary saying so, unless it is critical, a security hole or a data-integrity defect, so
  a task no longer blocks on what a later task fixes. A re-review reads it against the task's
  whole range, and each finding it was sent keeps its severity until it is addressed. The
  reviewer, security-reviewer and data-reviewer point at that rule, and a Fix that ends clean
  appends its minors to the ledger as a plan task does.

## [0.3.1] - 2026-10-13

### Changed
- README: banner, badges; issue and pull request templates; more plugin keywords.
- README: says what GTM costs in agent time, measured on its own branches; how specialist
  triggers can miss a file; stealth mode as keeping working files out, not hiding AI use.
- Docs: the method, glossary and install page say where the Fix ceiling is set (the team
  profile's Gates, changed with `/gtm:tune`) and what happens past it (the Fix continues as a
  Feature from the spec, its commits kept).

### Fixed
- A Fix now escalates at the team profile's Fix ceiling, not always past 3 files: the workflow
  arguments `/gtm:deliver` builds, which a Fix reuses, carry `fixCeiling`. The workflow test checks
  that each skill passes every argument its workflow reads.
- Install: the pinned-ref example names a real tag, `#v0.3.0`; `v0.1.0` is a branch, not a tag.
- The read-only roles (reviewer, security-reviewer, data-reviewer, final-reviewer, design-critic,
  ux-qa) end on the structured verdict a workflow asks for: a report goes only to a report file
  they are given, else into the verdict's summary, and they never create one. The design critic
  works within about 30 tool calls. Its verdict was lost in 3 passes out of 5.
- A critic or reviewer that loses its verdict is retried once when it throws, on a 25-call
  budget, with the same diff, findings, model and effort; a second throw keeps the old fallback
  (the design loop stops not passed, the task records `<role> returned no review`). A blocked or
  skipped role returns nothing and is not re-dispatched: it goes straight to that fallback. That
  finding starts no fix round and keeps the task `OPEN`; the role no longer re-reviews a later fix
  diff in place of the task's own, which could end a task `CLEAN` with no review of its own diff
  from that role. An implementer or fix round that throws is `BLOCKED`, as one that returns nothing.
- A review with a `fix` verdict and no critical or important finding is no longer an approval: it
  counts as an important finding carrying the reviewer's summary, gets a fix round and a
  re-review. A role that gives no re-review keeps the findings its fix round got open, not only
  `<role> returned no review`. `/gtm:deliver` stops on that `OPEN` too and offers to re-run the
  missing review.

## [0.3.0] - 2026-10-12

### Added
- Workflow test (`scripts/workflows.test.mjs`, no dependencies): runs deliver-task and
  design-loop against scripted agents and checks what they return and whom they dispatch,
  with which model and effort: fix rounds, the Fix ceiling, the specialists a Fix keeps on
  security and data ground, the design bar and rounds. `scripts/validate.mjs` runs it.

### Changed
- Install docs: in the VS Code extension, reload the window to see new or updated skills in the
  command menu; `/reload-plugins` alone does not refresh it.
- A Fix on security or data ground no longer escalates to a Feature: the specialist for that
  ground joins the reviewer, and only a Fix past the Fix ceiling escalates. A schema, migration or
  auth change is still a Feature from the track pick (position 9, docs/positions.md).
- A small Feature (no screen, schema, migration or auth change, at most twice the Fix ceiling in
  estimated files) gets its spec and plan from one architect pass; the plan step keeps that plan
  unless a card is answered otherwise or the spec changes. The track pick says small or not, with
  the file count.
- Fix rounds go back to every specialist whose ground the fix touches, on every track, even after
  its approval. A Fix that grows past the ceiling in a fix round escalates and carries its open
  findings to the Feature flow.

### Fixed
- Fix rounds keep the implementer at `max`, or any effort outside `low` to `xhigh`, instead of
  dropping it to `medium` on the first round; `low` to `xhigh` still rise one level per round.

## [0.2.0] - 2026-10-12

### Added
- Stealth mode (`stealth: on|off` in `.gtm/config.yml`, chosen at `/gtm:init`, switched with
  `/gtm:tune`): GTM's files stay out of the tracked tree, nothing it writes into the project names
  it, no attribution trailers, branches follow the project's pattern.
- Project voice guideline (`guidelines/voice.md`) in every project, mandatory with stealth on:
  text written into the project follows its own history and docs, in plain writing. The
  implementer, ship and retro read it.
- Footprint check (`plugins/gtm/scripts/footprint-check.mjs`, no dependencies): scans the branch
  name, commit messages, PR text, added lines and new file names for GTM's vocabulary, excluded
  paths, attribution and writing tells; `/gtm:ship` runs it with stealth on and stops on a hit.
  Patterns are configurable under `footprint` in the config; `scripts/validate.mjs` runs its
  fixture test.
- Docs: a Stealth mode section in the method, position 15 ("GTM serves the project, it does not
  sign it"), glossary entries, a README line.

### Fixed
- Decision cards render as plain Markdown (a bold question, an options table, one line with the
  recommendation and the cost if wrong) with labels in the human's language, instead of a code
  block with English labels. The briefing format keeps prose, cards and tables out of code fences
  and lines within an 80-100 column terminal.

## [0.1.1] - 2026-10-12

### Changed
- Init recommends GTM's conventions (merge commits, never rewrite pushed history) unless the
  repository's history clearly shows another established practice; it then cites the evidence and
  still states GTM's default and why.
- Init runs only fast verify commands (lint, typecheck or a smoke test) within 90 seconds and marks
  the rest `[CHECK]`; the first `/gtm:deliver` run confirms them. The draft takes about 1-2 minutes.

### Fixed
- Docs name the entry point `/gtm:gtm`; bare `/gtm` may resolve when unambiguous.

## [0.1.0] - 2026-10-12

### Added
- Marketplace `gentleteam` and plugin `gtm`.
- Three tracks (Fix, Feature, Milestone) with automatic, one-way escalation from Fix to Feature.
- Eleven role agents: analyst, designer, design-critic, architect, implementer, reviewer,
  security-reviewer, data-reviewer, ux-qa, final-reviewer, release-qa.
- Workflows `design-loop` and `deliver-task`, taking the project's team profile per dispatch.
- Skills `/gtm`, `init`, `design`, `spec`, `plan`, `deliver`, `ship`, `retro`, `tune`, `brief-me`.
- Templates for the brief, config, team profile, conventions and eleven guideline files, backlog,
  spec, plan, ledger, and the human briefing format.
- Docs: manifesto, positions, principles, method, roles, glossary, install, companions,
  contributing; CI validation of manifests, frontmatter and workflow syntax.
