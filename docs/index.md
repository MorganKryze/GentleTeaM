---
title: What GTM is
description: A team of agents designs, builds and reviews your change in Claude Code. You make three decisions.
hideTitle: true
---

# A team of agents builds your change. You make three decisions.

::: callout summary
- **You will learn:** what GTM does, where you decide, and which page to read next.
- **Reading time:** 3 minutes.
- **Before this:** nothing.
:::

GentleTeaM (GTM) is a plugin for Claude Code. Its agents draw the
[mockups](/reference/glossary/#mockups) of your change (each new screen, light and dark), write
its [spec](/reference/glossary/#spec) (what will be built and how it is checked, opened by a
ten-line [summary](/reference/glossary/#summary) that you read), then build and review
it. You step in
at three [checkpoints](/reference/glossary/#checkpoint), the moments where you decide.

Ask Claude Code alone for a feature and you get code. With GTM you also get mockups you
approved, a spec you read in a minute, reviews that tried to break the change, and the list of
every decision the team took without you, each with its cost if wrong.

::: button "Start the tutorial" /tutorial/first-feature/ ::: ::: button "Install GTM" /start/install/ :::

## Where do I decide?

```mermaid
---
config:
  themeVariables:
    fontFamily: Helvetica Neue, Helvetica, Arial, sans-serif
    fontSize: 16px
  htmlLabels: false
  flowchart:
    htmlLabels: false
    useMaxWidth: false
    nodeSpacing: 24
    rankSpacing: 30
    padding: 12
---
flowchart TD
  R[Your request] --> M[The team draws<br/>the mockups]
  M --> C1([Checkpoint 1<br/>You approve the mockups]):::you
  C1 --> S[The team writes the spec]
  S --> C2([Checkpoint 2<br/>You approve the summary]):::you
  C2 --> B[The team builds<br/>and reviews each task]
  B --> C3([Checkpoint 3<br/>You give the go]):::you
  classDef you stroke-width:1px
```

How to read it: amber nodes are yours, grey nodes are the team's. With no screen change, the
mockups step is skipped.

::: grids

::: grid

### Amber is you

On every page of this site, amber marks the moment where you act. Everything in grey is the
team's work, settled between the team's roles without you.

:::

::: grid

### Three checkpoints for a Feature

A [Feature](/reference/glossary/#feature) is one capability on one branch. You look at the
mockups, approve the ten-line summary of the spec, and give the go. A
[Fix](/reference/glossary/#fix), the small change, has two: you approve a three-line design,
then give the go.

:::

::: grid

### Nothing leaves without your go

No push, merge or release happens until you say so, now or ahead for one class of change with a
[standing go](/reference/glossary/#standing-go), and the history is kept as it was written.
You are shown every decision the team made for you, with its cost if wrong.

:::

:::

## What do I get?

::: grids

::: grid

### Reviews that try to break it

Each task's reviewer plants defects in the change to prove its tests catch them. A security
reviewer reads trust boundaries and secrets; a final reviewer reads the whole branch against the
spec.

:::

::: grid

### Control in proportion to risk

A [Fix](/reference/glossary/#fix) gets a three-line design and one light review. Data,
security and sign-in code get the full loop. A small change can be done by the Claude you talk
to, with no agents at all.

:::

::: grid

### Your repository's posture, read

Every 30 days GTM checks branch rules, required checks, dependency and secret scans, pinned
actions and the agent config, and shows each gap as a decision. It changes nothing on its own.

:::

::: grid

### No footprint where you ask for none

[Stealth](/reference/glossary/#stealth) mode keeps GTM's files and words out of a repository
that is not yours, and checks each branch before the push.

:::

:::

## Choose your way in

::: grids
::: grid
::: card "[Start here](/start/install/)"
What GTM is, and how to install it in two commands.
:::
:::
::: grid
::: card "[Tutorial](/tutorial/first-feature/)"
Your first Feature, from the request to the merge.
:::
:::
::: grid
::: card "[Guides](/guides/which-size/)"
One question per page, such as which size your change is.
:::
:::
::: grid
::: card "[Reference](/reference/roles/)"
The roles, the files GTM keeps, and every term.
:::
:::
::: grid
::: card "[Why](/why/)"
The problem GTM answers, and what it costs you.
:::
:::
:::

## Install

::: callout term "In a Claude Code session"
```text
/plugin marketplace add MorganKryze/GentleTeaM
/plugin install gtm@gentleteam
```
:::

Then, in your project, run `/gtm:init`. GTM reads your repository and drafts a one-page
[brief](/reference/glossary/#brief) of your project's purpose, users and limits, and you
approve it.

## What does it cost?

GTM spends agent time to save your attention. Measured per task on GTM's own branches (GTM 0.23
to 0.28):

| How the task ran | Time per task | Agent tokens per task |
| --- | --- | --- |
| Agents, text path | 5 min | 42k |
| Agents, full path | 34 min | 217k |
| The lead in session, no agent | 8 min | 0 |

Installed and idle, GTM adds about 760 tokens to a session. A Feature run by the agents uses more
of your plan than asking Claude Code directly; a Fix, or [the lead in
session](/guides/which-size/#can-the-lead-do-it-in-session), is the cheap path.
