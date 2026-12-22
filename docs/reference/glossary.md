---
title: Glossary
description: Every term GTM uses, in one line each.
---

::: callout summary
- **You will learn:** what each GTM term means, and which file, command or setting it names.
- **Reading time:** 4 minutes, or look up one term.
- **Before this:** nothing; to see the terms at work, follow
  [your first Feature](/tutorial/first-feature/).
:::

## What does each term mean?

### Art direction {#art-direction}
The stage of `/gtm:design` for a new look: the art director proposes three directions and you pick
one before any designer draws.

### Backlog {#backlog}
`.gtm/backlog.md`: epics, their stories, priority and status, one table per epic.

### Brainstorm {#brainstorm}
`/gtm:brainstorm`: explores a vague idea with you, in one of three stances, and keeps the result
in a note under `.gtm/brainstorms/` that the spec cites.

### Brief {#brief}
`.gtm/brief.md`: your project's one-page constitution: purpose, users, principles, limits.

### CI-only red {#ci-only-red}
A check that went red in CI on a commit whose local gate is green. `/gtm:ship` gives it a class
and runs the failing test again only in the [runner's conditions](#runners-conditions), never the
red check itself.

### Checkpoint {#checkpoint}
A moment where you decide, three per Feature: the mockups, the summary and the go, at
`/gtm:design`, `/gtm:spec` and `/gtm:ship`.

### Companion {#companion}
A plugin or skill you installed that GTM can use when your team settings turn it on: impeccable
for screens, humanize for prose, break-ui for worst-case data, review-animations for motion. It
only adds findings, and GTM never installs one.

### Confirmation {#confirmation}
What would show a decision still holds, named in its row of the spec: an acceptance line, a step
of the gate, or a named review when nothing can be measured.

### Conventions {#conventions}
The project's rules, one file per area: `conventions.md` in `.gtm/`, and its files under
`guidelines/`.

### Correction round {#correction-round}
The implementer fixes open findings, then the same reviewers re-check; 3 at most (`team.md`), each
raising the implementer one level, up to `high`, or `xhigh` on a risky path.

### Craft {#craft}
What a studio knows about a kind of job, one file per job (brand, website, mobile) under the
plugin's `templates/crafts/`, read only when a prompt names it.

### Decision card {#decision-card}
A question, its options, a firm recommendation and the cost if wrong; in a spec, its criteria,
at most one objection. Under a [mandate](#mandate): only at four moments, via `AskUserQuestion`.

### Decisions made for you {#decisions-made-for-you}
What the team decided unasked, with its cost if wrong: in `ledger.md` as `ruling` lines; under
a [mandate](#mandate), `ruling · default: …` for those taken by default, counted in `state.json`.

### Dry run {#dry-run}
The architect runs a risky task's code in a scratch copy while planning, to prove the plan; risky
paths are set in `team.md`, and work on them raises the security and final reviewers one level.

### Dig {#dig}
`/gtm:brief-me` asked to challenge an artifact with one method; it changes no file.

### Escape {#escape}
A defect found after the merge of the branch that brought it; the logbook keeps one `escape` line
each, with the review path its task took.

### External judge {#external-judge}
An outside service GTM may ask, in a project you listed on your own machine, with your key,
whether fixing a finding changes what a user gets; it can only lower such a finding to `minor`,
never raise one. See [the external judge](/reference/settings/#the-external-judge).

### Feature {#feature}
One capability on one branch, with three checkpoints, started with `/gtm:gtm`.

### File limit for a fix {#file-limit-for-a-fix}
The most files a Fix may change, 3 by default: the `Fix track ceiling` line in `team.md`. Past
it, a fix grows into a Feature.

### Final review {#final-review}
One last review of the whole branch against the spec and the plan, by the `final-reviewer`, once
every task is done.

### Fix {#fix}
A change of at most 3 files with no schema or sign-in change, run by `/gtm:gtm`.

### Handoff {#handoff}
`handoff.md`, written by `/gtm:pause`: what was stopped, what waited, the worktrees kept and the
command that resumes.

### Lead in session {#lead-in-session}
A Fix or a small Feature the lead does itself, with no workflow and no reviewer agent: faster
and without agent tokens, at the cost of a second pair of eyes. See
[which size](/guides/which-size/#can-the-lead-do-it-in-session).

### Landing {#landing}
What `/gtm:ship` records under a standing go instead of pushing: the class, the commit and its
proofs, in `.gtm/reports/<slug>/landing.json`, for a program of yours to check and merge.

### Lens {#lens}
The method behind an item, named at its end as `(lens: <method name>)`.

### Logbook {#logbook}
`ledger.md`, in `.gtm/`: one line per lesson, decision or deferred finding, kept across changes.
The retro checks its format; a run cut short is marked `cut`, so the measure counts it.

### Mandate {#mandate}
Four lines letting `/gtm:deliver` settle reversible decisions alone; it asks you only at four
moments: a costly or irreversible choice, a very visible one, the end of the run, a release.

### Milestone {#milestone}
Work across several branches, each run as a Feature, tracked as an epic in `backlog.md`.

### Mockups {#mockups}
One page showing each new screen in light and dark, scored by the critic, kept in `.gtm/mockups/`.

### Mutation {#mutation}
A small planted change; it survives when no test catches it.

### Reflex {#reflex}
A method a role applies every time, listed in its file; it adds a lens and never weakens a check.

### Posture reading {#posture-reading}
At most every 30 days, `/gtm:gtm` reads your repository's CI/CD posture: a branch no rule protects,
a check that blocks nothing, no dependency or secret scan, loose workflows or agent config. It
shows up to three gaps as decisions and changes nothing in your repository.

### Project sheet {#project-sheet}
`sheet.json` in your GTM folder, one page of the project as data for a program of yours, kept
while `project.sheet` is `on`; see [what it holds](/reference/gtm-folder/#project-sheet). Not a
[speciality sheet](#speciality-sheet).

### Retro {#retro}
`/gtm:retro`: distils a delivered branch into at most five lessons and guideline edits.

### Review path {#review-path}
How much review a task gets, set by the `review path` lines in `team.md`: `text` (the reviewer
alone, no mutation), `code` (plus the security reviewer) or `full` (every triggered specialist).

### Roundtable {#roundtable}
The voices of a brainstorm: architect, security, UX, data and a user or a skeptic, played in the
chat, each line prefixed with its speaker.

### Runner's conditions {#runners-conditions}
The CI runner's OS family, toolchain and, as far as stated, its architecture, CPU and memory,
rebuilt on your machine by the `verify.runner` command, such as `docker run --rm --init …`.

### Spec {#spec}
The document the architect writes before any code, in `.gtm/specs/`: what will be built, what is
left out, and how each part is checked.

### Speciality sheet {#speciality-sheet}
One file per speciality that a plan names for a task, at most 2 per task: it adds a lens to the
roles that read it and never softens a check. Not the [project sheet](#project-sheet). The set
is frozen at 38 sheets until their measure shows which ones earn their place.

### Stealth {#stealth}
`stealth: on` in `config.yml`: GTM keeps its files out of the tracked tree and its names out of
everything it writes into the project.

### Stance {#stance}
Who brings the ideas in a brainstorm: facilitator (only you), partner (you and the team) or
ideate for me (the team, and you keep or drop).

### Standing go {#standing-go}
Your go given ahead for one class of change, `docs`, until you take it back: `git.push: standing`
and a line `/gtm:tune` writes on your answer. GTM still pushes nothing; tags and releases ask.

### State of the art {#state-of-the-art}
What `/gtm:research` reports on a domain from public sources: its practices, its tools and what
changed, with cards you `adopt` or `leave`.

### Summary {#summary}
The ten lines at the top of a spec in `.gtm/specs/`, written for you.

### Taste score {#taste-score}
The lowest of the design critic's five grades on a board drawn from a picked direction. The bar is
the `taste threshold` line in `team.md`, 7 out of 10 by default.

### Team settings {#team-settings}
`team.md`, in `.gtm/`: which roles run, how hard each one thinks, and why, each with its date.

### Tune {#tune}
`/gtm:tune`: re-evaluates your team settings and conventions from the logbook's evidence, and
switches stealth on or off.

## Internal terms

These appear only in the reference and in the team's reports.

- **EARS:** Easy Approach to Requirements Syntax, the form of a spec's acceptance lines.
- **footprint check:** the scan `/gtm:ship` runs in stealth; a hit stops the ship.
- **gate:** a check that must pass before work moves on; see
  [How the team works](/reference/how-the-team-works/).
- **GTM root:** the folder holding GTM's files, `.gtm/` by default.
- **hand-back:** an agent's return: ten lines or a structured object.
- **hand-off:** giving an agent paths to files instead of pasting their content.
- **minor:** a review finding that does not block a task; logged and triaged by the final review.
- **NEEDS CLARIFICATION:** a marker for something the spec must not guess; none may remain.

## Retired words

Older docs and reports may use these; each now has a plain word.

- **Board:** now mockups.
- **Escalation:** now "a fix that grows becomes a Feature".
- **Fix ceiling:** now file limit for a fix.
- **Fix round:** now correction round.
- **For you:** now summary.
- **Ledger:** now logbook.
- **Replay:** now dry run.
- **Ruling:** now decisions made for you.
- **Team profile:** now team settings.
- **Touchpoint:** now checkpoint.
