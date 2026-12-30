# Delivery: the rules `/gtm:deliver` reads here

> The plugin's delivery rules that do not fit in the deliver skill (128 lines). Read when the
> skill points here; the skill keeps its steps, this file their shapes. Never copied into a
> project.

## The progress line's tail
Every run's progress line (design, spec, spec+plan, plan, second reading, plan critic, task,
deferred or re-run review, hand, final review, re-review, fix wave, ship's `ci`; a direct dispatch
counts as 1 agent) ends with five segments, in this order, after every segment it has today:
`· start <S> · end <E> · models <M> · causes <C> · path <P>`
- `<S>`, `<E>`: UTC instants to the second, `YYYY-MM-DDThh:mm:ssZ`, read from the clock (`date -u
  +%Y-%m-%dT%H:%M:%SZ`) when you dispatch and when the result returns, or from what Claude Code
  recorded for that run; a hand line, when you start the edit and when its last check returns.
  Never estimated, never written later from memory: an instant you do not have is `?`.
- `<M>`: each role the run dispatched, as dispatched, `<role> <model>/<effort>` joined by `, `, a
  role at two efforts showing each (`implementer opus/low/medium`). A workflow run: its result's
  `trace.models`, copied as it is. A direct dispatch: the model and effort you passed, after a
  `limits: lighter` ruling and the raises of `templates/team.md`. Nothing dispatched: `none`. A
  model or effort you did not pass: `?`.
- `<C>`: the blocking findings that started each correction round,
  `<round>:<role>/<severity>/<category>` joined by `, `. A workflow run: its result's
  `trace.causes`, copied as it is. A final review whose must-fix start a fix wave or a hand fix:
  `1:final-reviewer/important/<category>` per must-fix. No round: `none`.
- A category is one of `behaviour`, `security`, `proof`, `doc`, `form`, `runner`; a missing or
  unknown one is `?` and never stops a run. `runner` is given only by ship's `ci` line
  (`templates/runner.md`); the reviewers keep their five.
- `<P>`: a workflow run's `trace.path`; a task's re-run, deferred or hand line, its task's path;
  any other line `none`; unknown `?`.
- Before the tail, the skill's `· <a> agents` takes Claude Code's
  `agent_count` (a dispatch is 1 agent).

Nothing else in the line changes, and segments are only added at its end, so every reader of
today's lines reads them as before. A run's line without this tail lacks its trace.

A cut run, one that ends without its hand-back or result (a turn cap, a usage limit, an API
error), keeps the status it left and ends its line, after the tail, with `· cut
reports/<slug>/<file>.md` when that report file exists and is not empty, else `· cut none`. This
records the cut and nothing more: nothing here resumes the run.

## Before each dispatch
Before a task's or a Fix's workflow, a re-run review, a re-review, a hand fix's brief, a fix wave
and the final review, read the slug's ledger `ruling` lines and the human's answers newer than the
brief. Write each one that changes its scope, its files or a decision into the brief, quoted word
for word with its date, never paraphrased; a brief that applies a ruling, an answer or a spec line,
whatever its age, quotes it the same way, with its date or its id. End the brief with
`> Ledger read to line <n> (<date>).`

## Wave width
Before each parallel wave (deliver §3), a resume's too, its width `n` is the Gates line
`wave width: <n>` of `<root>/team.md`: absent, the wave's length; not a whole number of 1 or more,
1 with a Heads-up. A wave longer than `n` runs in parts of at most `n` tasks, in plan order, each
merged and gated (deliver §3 step 2) before the next starts; at `n` = 1 a task with no worktree yet
runs alone as deliver §2 says. The order of tasks, their briefs and tiers do not change, and the
wave's range review covers the whole wave once its last part has merged.

## Review paths
The `review path` lines read as the workflow reads them: a file on the data reviewer's triggers, on
a risky path or given as an absolute path reads `full`, whatever line covers it; else a file on a
`code` regex reads `code`, else on a `text` one `text`, else `full`; a task takes its heaviest
file; no file reads `full`; a regex that fails or is empty matches nothing; anything but a map of
objects reads as no line.
Once a task returns, its range's files from git (deliver §1) are matched against them. A heavier
path than its `trace.path`, or a reviewer that path calls for missing from its `reviewers`: each
reviewer it calls for reviews the range (`review: "range"` with git's files, or a direct dispatch
on a Fix) before the next task, the reviewer with the full path's mutation order when the path
rose to `full`; the heavier path holds for that task once that review is clean. A `trace.path`
of `none` or `?`, or none at all, reads lighter than any path, so git's path holds.

Tiers (`review cadence` set; not a Fix), on each task's files once it returns: a per-task
specialist its path calls for on a standard task → Heads-up, `review: "range"` on its range,
guarded from then on; a specialist its path calls for missing from a guarded task's `reviewers`
reviews it alone. `GATED`: `verify.gate` on its head, red → `BLOCKED` (deliver §2 step 4's card);
a clean deferred review with the `reviewer` over its range appends its own line. A wave (a deliver
§3 wave, or consecutive standard tasks up to a guarded task or the plan's last) gets `review:
"range"` on its range after its merges; before deliver §4, `review: "branch"` fork point to
`HEAD`; each with `files` from git. `OPEN`, `BLOCKED`, no review → deliver §2 step 4's card, minors
to the ledger (a re-run appends none twice). A resume runs each owed review before deliver §4. A
Heads-up per `Cadence` log.

## Re-reviews
Outside the workflow (a hand fix's re-check, the final review's second pass), only the roles whose
blocking findings the fix answers re-review, with each specialist its path calls for whose ground
the fix touches, on the range since the review they answer; the whole task's range, or the branch
for the final review, when one of those findings is category `security` or comes from the
security or data reviewer. Its path: the task's, or the one the fix's own files from git read
when heavier, never lighter (the final review's: `full`). A path that rose to `full` sends the
reviewer the full path's mutation order, as `## Review paths` says. Its words, as the workflow's:
"this task is on the full review path, so no light path skip applies. Plant your mutations now,
whatever the round, as your Mutations paragraph says, and return their count."

## The team arg
`planned`: the task's Files paths from the plan (Create and Modify), repo-relative and bare, with no
backticks or labels; the workflow picks the implementer's model on them (`templates/team.md`'s
Roles note).
`team` comes from the project's `<root>/team.md` Roles table, read again before each task: never
the plugin's `templates/team.md`, an earlier run's args, a saved args file or a brief. Its one
override is a `limits: lighter` ruling for this slug (deliver §1); any other ruling that sets a
role's model or effort binds only the slugs its line names, and no other. Before each dispatch run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/team-check.mjs <root>/team.md '<team JSON>'`, with `--lighter
<roles>` for the roles this slug's `limits: lighter` ruling names: each `drift` line (a role off
its row, or a dispatched role left out) goes back to the row before the dispatch, with one
Heads-up; `team ?` dispatches nothing: a Heads-up and a card (fix `team.md` / dispatch on the
agents' own defaults). After each run, the measure runs
`role-split.mjs --models "<folder>"` too: each `drift <role> asked <a> ran <r>` line is one
Heads-up and one ledger `usage` line `model drift: <role> asked <a> ran <r>`.

## Base moved before the final review
Before deliver §4 dispatches the final reviewer, and before its second pass, run `git fetch
--quiet <remote>`, the remote of `<git.base>`'s upstream when it has one (a failed fetch: a
Heads-up, the local count only); count `git rev-list --count HEAD..<ref>` for the local
`<git.base>` and for its upstream. For each `<ref>` above 0, local first, another branch landed
since this one was cut: run `git merge --no-ff --no-edit <ref>` whatever `git.merge`
says (it governs how the branch lands, not how the base comes in), never a rebase or a squash,
then gate once. That pass reviews the whole branch, from `git merge-base <ref> HEAD` to `HEAD`,
over `## Re-reviews` and any base recorded before the merge, a resume's included; so the review
reads the code as it will land and its diff shows no false revert. A conflict or a red gate stops
there: a Heads-up and a card (resolve by hand / review without the base: `git merge --abort`, or
after a red gate a reset to the pre-merge head; the go then carries a Heads-up that the base was
not taken in).

## Lowered findings
The workflow lowers an `important` finding of category `proof`, `form` or `doc` to a minor, with
`was` keeping its severity, when its task is off security and data ground: no file the task has
changed so far, nor the finding's own file, is on the security or data reviewer's triggers, on a
risky path or given as an absolute path, and the security reviewer did not raise it. Such a finding
starts no round. A finding a retry returns, one a re-review returns open and one the workflow adds
itself (a surviving mutation) are never lowered. Each lowered finding gets a ledger line of its
own, never batched, never taken for a duplicate, that ends `(<role>; lowered from <was>,
<category>)`. A task that lowered one brings the final review back (deliver §4), whose reviewer
reads those lines first; a Fix, with no final review, lists them under a Heads-up with the go.
A surviving mutation no finding reported starts a round: a lowered finding answers for it only as
`proof`, never as `doc` or `form`, and a minor the reviewer graded itself only as `proof` or with
no category, never as `doc`, `form`, `behaviour` or `security`.

## Judge
The external judge is on for a delivery only when both hold at its Prepare (deliver §1):
`node "${CLAUDE_PLUGIN_ROOT}/scripts/judge.mjs" --project "<top>" --check`, `<top>` the main
checkout's `git rev-parse --path-format=absolute --show-toplevel`, prints `{"v":1,"on":true}`
(anything else, a `why` included, or another exit: off, the `why` in a Heads-up); the project
ledger, any slug, holds no unstruck `ruling` line whose text starts `judge lowering off`. Only the
user's own list, `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/gtm/judge.projects`,
beside the key, turns it on; no line in `<root>` or the repository does, and GTM never writes
that list. Then every task's workflow gets `judge: { script, project }`, the client's absolute path
and `<top>`; otherwise no `judge` arg, and nothing leaves the machine.

A minor that carries `judge` gets the ledger line of a lowered minor, ending `(<role>; judge <p>;
lowered from important, behaviour)`, `<p>` as given; the final review reads it first and is never
skipped for it (`## Lowered findings`). Within a task, the workflow stops lowering once a point it
lowered comes back, counts each such point once in `back`, and turns a surviving mutation covered
only by a judged minor into a proof finding. A task run again (a resume, or after its card) whose
earlier run left a minor carrying `judge` in this slug's ledger gets no `judge` arg: that run cannot
tell such a point come back, so it never lowers it a second time.

At the run line, one `usage` line: `judge: <asked> asked, <lowered> lowered, <unavailable>
unavailable, <back> came back, <tokens> input tokens`, the tasks' `judge` counts summed.

A task whose `judge.back` is above 0, or a final-review must-fix on the file and category of a
minor the judge lowered in this slug: one `ruling` line `judge lowering off: <file>, <category>,
<where it came back>` per point the log names, or `judge lowering off: <n> came back` when it
names none, and a Heads-up; from then on no `judge` arg. GTM never strikes that line:
the human does, to reopen lowering.

## The lead's own files
Read before the first dispatch. The orchestrator keeps the scripts, logs and tool installs it
makes for a run in `<root>/reports/<slug>/lead/`, never in the session scratchpad, which Claude
Code can wipe mid-run; a log's name carries the run's start instant, so a rerun never overwrites
it. An agent never writes there. No secret or token goes in them.
The folder is out of git when `reports/` is excluded, as `/gtm:init` sets it.
Root inside the repository: with `<rel>` its path from `git rev-parse --show-toplevel`, run from
that top, if `git check-ignore -q <rel>/reports/<slug>/lead/` fails, the folder is not ignored:
write nothing there and stop with a Heads-up. A root outside the repository is out of git already.

## The lead in session
A Fix or a small Feature may be done by the lead itself, in the session, with no workflow and no
reviewer agent: with the human present and asking for speed or fewer tokens, on the text or code
review path, or on the full path when the branch ends with one Sonnet review of the branch before
the push, its findings fixed. It is never on a product's data or security ground (a migration,
sign-in, a trust boundary), a Milestone or a branch past 4 hours: those keep the full loop.
What stays: each test written first and seen red; one planted defect per new rule, each caught,
the test's exit read into a variable before anything else runs; the gate before each commit,
each exit read on its own; the changed documentation pages measured; the lead's files in
`reports/<slug>/lead/`; one progress line per task, written when its last check returns, with
`rounds 0 · <s> s · <t>k · <a> agents` and the tail above (`start`, `end` from the clock), `0k · 0
agents` with no review; the branch review gets its own line, its tokens and agents as Claude
Code reports them; then the ledger `run` line; the human's go before any push.
