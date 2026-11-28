# Git Branch

A Claude Code mod: which git branch the current agent is working on, in one short dim line above the prompt. Useful when several agents work in different worktrees or you jump between branches.

```text
⎇ feature/pagos
                                                          context 58% · 116k/200k
────────────────────────────────────────────────────────────────────────────────
❯ revisa el módulo de recepción de pedidos
────────────────────────────────────────────────────────────────────────────────
⏵⏵ auto mode on                                   5h ━━━━━━──── 58% ↻ 2h 10m
```

- A normal branch reads `⎇ main`; a detached HEAD reads its short id (`⎇ 1a2b3c4`).
- It looks for `.git/HEAD` in the session's directory and its parents, and follows the `.git` file that a git worktree leaves behind.
- It reads that one file at session start and after each turn (when a checkout could have happened), and shows nothing outside a repository. No subprocess, no polling, no extra request per render, so it costs almost nothing.
- It sits above whatever the engine and other plugins draw in the band; [Context Meter](../context-meter/README.md) stays at the right end of the line below. A survey hides it.

## Install

```text
/plugin marketplace add midudev/better-claude
/plugin install git-branch@better-claude
```

## How it works

One hooks module ([`hooks/register.tsx`](hooks/register.tsx)):

- `session.start` reads `.git/HEAD` from `e.cwd`, walking up to 32 parent directories.
- `turn.complete` reads it again through `$.session.cwd()` and only writes the atom when the name changed.
- A `ui.render` hook on `AbovePrompt` draws the name at the left end of the band; off the terminal or during a survey it passes the drawing through.

## Development

```bash
claude plugin validate ./plugins/git-branch   # from the repository root
claude plugin test ./plugins/git-branch       # runs hooks/register.test.tsx against the engine
```

MIT © Miguel Ángel Durán (midudev)
