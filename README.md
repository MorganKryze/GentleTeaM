# GentleTeaM (GTM)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
  <img alt="GentleTeaM, a light agent-team method for Claude Code: you approve the mockups, the summary and the go" src="docs/assets/banner-light.png">
</picture>

[![Release](https://img.shields.io/github/v/release/MorganKryze/GentleTeaM)](https://github.com/MorganKryze/GentleTeaM/releases)
[![validate](https://github.com/MorganKryze/GentleTeaM/actions/workflows/validate.yml/badge.svg)](https://github.com/MorganKryze/GentleTeaM/actions/workflows/validate.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757)](https://morgankryze.github.io/GentleTeaM/start/install/)

**An agent team for Claude Code. You make three decisions; it does the rest, and shows its
proof.**

Ask Claude Code for a feature and you get code. You do not get mockups you approved, a spec you
can read in a minute, a review that tried to break the change, or the list of what was decided
without you. GTM gives you all four. Thirteen role agents draw, specify, build and review your
change; you step in at three checkpoints, and nothing is pushed, merged or released without your
go.

```text
your request → mockups → spec → plan → each task built and reviewed → your go
                  ▲          ▲                                           ▲
             you approve  you approve                               you decide
```

## 📦 Install

In a Claude Code session:

```text
/plugin marketplace add MorganKryze/GentleTeaM
/plugin install gtm@gentleteam
```

Then run `/gtm:init` in your project. GTM reads your repository and drafts a one-page brief of
its purpose, users and limits for you to approve. From there, describe a change in plain words.
Project-wide install, updates and pinning:
[install](https://morgankryze.github.io/GentleTeaM/start/install/).

## 🧭 One size per change

GTM sizes each request and spends only what it needs.

| Track | When | You decide |
| --- | --- | --- |
| **Fix** | at most 3 files, no schema or sign-in change | a three-line design, then the go |
| **Feature** | one capability on one branch | the mockups if screens change, a ten-line summary, the go |
| **Milestone** | several branches, or a new surface | the split into branches, then each branch as a Feature |
| **In session** | a Fix or a small Feature, when you want it fast | the go: the Claude you talk to does it, no agents |

Not sure? GTM asks at most two questions and proposes the track:
[which size is my change?](https://morgankryze.github.io/GentleTeaM/guides/which-size/)

## ✅ What you get

- **Three decisions, not thirty.** The team settles the rest between its roles and lists every
  decision it took without you at the end, each with its cost if wrong.
- **Reviews that try to break the change.** Each task's reviewer plants defects in it to check
  the tests catch them. A security reviewer reads trust boundaries, secrets and workflows. A final
  reviewer reads the whole branch against the spec.
- **Nothing leaves without you.** No push, merge, tag or release without your go, now or signed
  ahead for one class of change. History is kept as written.
- **Control in proportion to risk.** A text change gets one light review; data, security and
  sign-in code get the full loop.
- **Your repository's posture, read.** Every 30 days GTM checks branch rules, required checks,
  dependency and secret scans, pinned actions and the agent config itself, and shows each gap as a
  decision. It changes nothing on its own.
- **No footprint where you ask for none.** Stealth mode keeps GTM's files and words out of a
  repository that is not yours, and checks each branch before the push.
- **A trail you can audit.** A ledger of rulings, lessons and measured runs that `/gtm:retro`
  turns into rules for the next branch.

## 💸 What it costs

GTM trades agent time for your attention. Measured per task on GTM's own branches (GTM 0.23 to
0.28):

| How the task ran | Time per task | Agent tokens per task |
| --- | --- | --- |
| Agents, text path | 5 min | 42k |
| Agents, full path | 34 min | 217k |
| The lead in session, no agent | 8 min | 0 |

Installed and idle, GTM adds about 760 tokens to a session. A Feature uses more of your plan
than asking Claude Code directly; a Fix is the cheap path. What a change costs and how to lower
it: [the cost guide](https://morgankryze.github.io/GentleTeaM/guides/too-slow/).

## 🧪 Built the way it asks you to build

GTM delivers GTM. Every change to it goes through its own tracks, with tests written first, a
twin for each test that proves the test can fail, a regression check of its agent prompts run k
times per task, and CI with CodeQL and pinned actions.

## 📚 Documentation

The site, <https://morgankryze.github.io/GentleTeaM/>, has five paths:
[Start here](https://morgankryze.github.io/GentleTeaM/start/install/) ·
[Tutorial](https://morgankryze.github.io/GentleTeaM/tutorial/first-feature/) ·
[Guides](https://morgankryze.github.io/GentleTeaM/guides/which-size/) ·
[Reference](https://morgankryze.github.io/GentleTeaM/reference/roles/) ·
[Why](https://morgankryze.github.io/GentleTeaM/why/). Release notes: [changelog](CHANGELOG.md).

## License

[AGPL-3.0-only](LICENSE).
