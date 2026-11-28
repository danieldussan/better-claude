# Context Meter

A Claude Code mod: how full the session's context window is, always in sight, right above the prompt at its right end. No more typing `/context` to decide whether it is time to compact.

```text
                                                                  context 58%
────────────────────────────────────────────────────────────────────────────
❯ revisa el módulo de recepción de pedidos
────────────────────────────────────────────────────────────────────────────
⏵⏵ auto mode on                                   5h ━───────── 2% · 4h 41m
```

- **Under 50%**: dim gray, there is room.
- **From 50%**: yellow, a good moment for `/compact`.
- **From 75%**: red, compact now or start a new session.

Next to the percentage it shows the tokens behind it, dim: `context 58% · 116k/200k`. Set `exactTokens: true` in `/config` to read `116,432/200,000` instead. The count comes from the engine's own status-line figure; while it has none, both the percentage and the tokens are estimates, as `/context` counts them.

Both thresholds are settings (`warnAt`, `dangerAt`) in `/config`. The footer stays as it is, so it sits well next to [Sub Meter](../sub-meter/README.md).

Before the first response of a fresh session, and right after a compaction or a rewind, the engine has no reading yet. The meter then counts the window once, as `/context` does, and shows it with a `~` (`context ~16%`) until the next response brings the real figure.

A resumed or forked session is different: it brings its own `context_tokens`, so the meter uses that count directly (no `~`, no count) and shows the fill from the first frame.

## Install

```text
/plugin marketplace add midudev/better-claude
/plugin install context-meter@better-claude
```

## How it works

One hooks module ([`hooks/register.tsx`](hooks/register.tsx)):

- `$.session.usage()` gives the first reading at start; `session.measure` hands over `context.percent` after each response that moved it (the status line's `used_percentage`).
- A `classic.SessionStart` with source `resume` or `fork` brings `context_tokens`: the meter turns those into the fill at once, so the window is not counted again. A clear or a compaction drops that reading.
- A rewind changes the fill without raising any event, so every 2 seconds it reads `$.session.usage()` again (a free call) and takes the figure when it moved.
- While the engine has no figure, it calls `$.session.usage({ breakdown: 'full' })` once, the count `/context` makes, and keeps that estimate until the next response.
- A `ui.render` hook on `AbovePrompt` draws the meter at the right end of the band right above the prompt; whatever the engine or another plugin draws there (Image Preview's chips) stays above it.

## Development

```bash
claude plugin validate .   # from this folder
claude plugin test .       # runs hooks/register.test.tsx against the engine
```

MIT © Miguel Ángel Durán (midudev)
