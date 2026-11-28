# Cache Meter

A Claude Code mod: is your prompt cache still warm, and what will the next message cost? One dim text line above the prompt, no drawings, no font, no model calls.

```text
cache 52m left
⎇ feature/pagos

                                                          context 58% · 116k/200k
────────────────────────────────────────────────────────────────────────────────
❯ revisa el módulo de recepción de pedidos
────────────────────────────────────────────────────────────────────────────────
⏵⏵ auto mode on                                   5h ━━━━━━──── 58% ↻ 2h 10m
```

- **Warm** (green, dim): the cache is live for an hour after the last request; the line counts down (`cache 52m left`).
- **Cold** (yellow): the hour has passed, so the next message re-sends the conversation. It shows an estimate (`cache cold · $0.98 next`) or, with `showCost: false` in `/config`, the tokens to re-cache (`cache cold · 245k to re-cache`).
- A resumed or forked session seeds the clock from `seconds_since_last_response`; a `/clear` or compaction drops the reading. Subagents' turns do not warm this cache.
- The prices are **estimates** from a small table in [`hooks/register.tsx`](hooks/register.tsx) (`MODELS`, $ per million tokens): a cached read costs `read`, a cold message writes the cache at `2 × input`. Edit that table if prices change; the meter never calls a model or reads a bill.
- Nothing appears before the first turn. The countdown redraws once a minute, and the line yields to a survey.

## Install

```text
/plugin marketplace add midudev/better-claude
/plugin install cache-meter@better-claude
```

## How it works

One hooks module ([`hooks/register.tsx`](hooks/register.tsx)):

- `turn.step` stamps the exact start of each main-thread request; `turn.complete` adds the context size from `$.session.usage()` and the model from the turn.
- `classic.SessionStart` seeds resumed or forked sessions and clears on `clear` or `compact`.
- One `$.clock.every` per session redraws the minute countdown; the atom only changes when a request or a session event happens, so no figure is recomputed on every render.

## Development

```bash
claude plugin validate ./plugins/cache-meter   # from the repository root
claude plugin test ./plugins/cache-meter       # runs hooks/register.test.tsx against the engine
```

MIT © Miguel Ángel Durán (midudev)
