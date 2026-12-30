# Run view (NOW.md)

> The shape of `<root>/NOW.md`, the one-page view of where a run stands. Who writes it and when:
> the `gtm` skill §0. The facts come from `scripts/now-facts.mjs` (JSON); this page only renders
> them. The view is not a record: the logbook and the progress files are; it is rebuilt from them.

## Rendering rules
- Written whole, never appended to. In `language.human`, labels included. At most 30 lines of
  at most 100 columns; no table, no code fence.
- Only the JSON's fields reach the page: statuses, counts, times, durations, names. Never a
  finding, a commit message, a prompt or a hand-back. A `?` from the script stays `?`.
- Line 1: `# <slug> · <HH:MM of updated>`.
- First `>` line, the breadcrumb: `<epic> › <branch> › <phase> › task <n>/<N> · <clock>`. Leave
  out the epic when it is null, the task outside delivery, the clock when `eta.clock` is null.
- What runs: one `- <kind> <name> since <HH:MM> (<ageMin> min)` line per `running` item; when
  `mayHaveStopped`, add `, may have stopped: last change <lastChangeMin> min ago`. Under it, the
  line `  <since> · <worktree>`: the item's `since` as given (full date and time) and the worktree
  passed in its `--running` (none: leave out ` · <worktree>`), so `/gtm:status` can pass it back.
  Then one `- worktree <name> (<branch>)` line per worktree. An empty `running` reads "nothing".
- What waits: "nothing", or `<kind> · task <task> · <question>`, the question cut at 80
  characters, written by the writer in its own words (never pasted text).
- Next: `- step: <next>` and `- after this branch: <nextStory>`, each left out when null; both
  null: "nothing".
- ETA: `<minutes> min, ends about <clock> (median of <runs> runs)`. `eta.none`: "no measured run
  yet". `afterAnswer`: `<minutes> min after your answer`, no clock. `tasks` null: "after the plan".
- Paused (phase `paused`): breadcrumb `<epic> › <branch> › paused › task <n>/<N>`, no clock;
  what waits reads "resume with `<resume>`" and, under it, the `handoff` path.
- Events: the `events` list as given, newest first, at most three.
- Other branches: `- <branch> › <phase> › task <n>/<of> · updated <HH:MM>`: ` › task …` left out
  when `task` is null, `task ?` when it is `?`; ` · updated …` left out when `updated` is null.
- Rebuilt by `/gtm:status` (no `--running`, no `--waiting`): line 1 ends with ` · rebuilt`, in
  English whatever `language.human` (the `gtm` skill §0 reads it); what runs reads "what runs:
  unknown", the worktree lines still listed; what waits reads "what waits: unknown"; no clock in
  the breadcrumb or the ETA, since an answer may be pending.

## State and card file
- **State:** after each run view write, run the facts again with the same flags plus `--state
  '<root>/state.json'`, stdout dropped: the same view as versioned JSON for a program that follows
  the run; no skill or agent reads it back, the status line step only displays it.
  No run view written: no state. When the root is inside the
  repository and the state untracked, `/<rel>/state.json` goes to the exclude file as the `gtm`
  skill §0 adds `/<rel>/NOW.md`, when `git check-ignore -q <rel>/state.json` fails. Exit 3 (a
  worktree, a tracked or foreign file) or 2: one Heads-up per session, never a hold-up.
  While `config.yml`'s `project.sheet` reads `on`, the same state run also rewrites
  `<root>/sheet.json`, with no flag of its own; `/<rel>/sheet.json` goes to the exclude file as
  `state.json` does, when `git check-ignore -q <rel>/sheet.json` fails. Its exit 3: one Heads-up
  per session, never a hold-up.
- **Project sheet:** while the switch (`project.sheet` in `config.yml`) is on,
  never write `<root>/sheet.json` yourself: hand the owner's fields to the script, `node
  ${CLAUDE_PLUGIN_ROOT}/scripts/now-facts.mjs --root <root>
  --sheet '<root>/sheet.json' <<'GTM_SHEET'`, then one JSON object shaped as
  `templates/project-sheet.md` says, then `GTM_SHEET` alone on its line. Exit 1 names the refused
  field and why: fix that field and hand it once more; a `stored` or `off` refusal has no field to
  fix; that, refused again, or exit 2 or 3: one Heads-up per session, never a hold-up. Never
  shorten or reword the owner's words. Switch off: never run it.
- **Card file:** when a card is shown, never write `<root>/reports/<slug>/waiting.json` yourself:
  hand its content to the script, `node ${CLAUDE_PLUGIN_ROOT}/scripts/now-facts.mjs --root <root>
  --card <slug> <<'GTM_CARD'`, then one JSON object shaped as `templates/decision.md` says, then
  `GTM_CARD` alone on its line; then pass `--waiting '<kind>,<task>'`, `<task>` the plan task's
  number. Exit 1 names the refused field and why: fix that field and hand the card once more;
  refused again, or exit 2 or 3, show the
  card as is with one Heads-up per session, never a hold-up. The file holds one card: with two
  cards in one message, hand only the first, and the second once the first is answered. When the
  card is answered, and the file still holds that card's `id`, record the answer before the run
  view's rewrite: the same command with `--answer <slug> --id <id> --asked <instant>`, that card's
  `id` and the `asked` its `--card` line printed, and the answer `templates/decision.md`
  describes: keep each card's `asked` from its `--card` line, or read it with the card when you show
  one from the file; never read it again when the answer comes. In the JSON handed to `--answer`,
  the words are one JSON string: a backslash `\\`, a quote `\"`, a line feed `\n`, never a raw line
  break. The ledger line quotes them as that same JSON string. The file stays, answered, until the
  slug's next card.
  While the slug's card file holds an unanswered v1.1 card, the owner's next message, typed or
  brought by a resume, is its answer when it answers the card (a key, an option's message, or
  words meant as the other way): hand it whole as `other` before anything else, then act on the
  line's `option`, or on the words. A question or "continue" is answered in the conversation; the
  card stays waiting. One reply for two cards answers the first; the second is handed again. A
  resumed session does this first.
  An answer refused, any exit but 0: change nothing, keep the ledger line quoting it, add one
  Heads-up; never shorten or reword the owner's words to fit. The same words refused a second
  time under `answer`: say why in one line and ask the owner to send the answer again; never
  reword them. The one exception: a refusal whose `field` is under `pieces[` (a piece's file
  changed): hand the card again with that piece fixed or dropped, then record the same answer on
  the new card, with its `id` and the `asked` its `--card` line printed; the owner is not asked
  again. Refused `id`, the file holds a newer card: never hand the old card again; say the card
  moved on, keep the answer in the ledger line,
  show the newer card as the file holds it, without handing it to the script, and ask the owner
  which card the answer is for. Refused with field `.` (`json` or `none`) or any other field: the
  first rule holds, one Heads-up, nothing handed again.

## Example

```markdown
# where-am-i · 10:00

> GTM proportional assurance › feat/where-am-i › delivery › task 3/5 · 10:37

## What runs
- task t3 since 09:50 (10 min)
  2026-10-15T07:50:00.000Z · GentleTeaM-wt-where-am-i-t3
- worktree GentleTeaM-wt-where-am-i-t3 (feat/where-am-i-t3)

## What waits on you
nothing

## Next
- step: task 3
- after this branch: L, usage-aware

## ETA
36.5 min, ends about 10:37 (median of 2 runs)

## Last events
- t2: clean
- t1: clean
- plan: approved

## Other branches
- feat/clean-stop › spec · updated 09:12
```
