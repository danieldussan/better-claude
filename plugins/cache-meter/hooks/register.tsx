import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { CacheFacts } from '../types'

const cache = atom({ plugin: 'cache-meter', key: 'cache' } as const, null as CacheFacts | null)

/** The prompt cache lives an hour after the last request that read or wrote it. */
const TTL_MIN = 60
const TTL_MS = TTL_MIN * 60_000
// A minute-resolution countdown does not need redrawing more often than that.
const TICK_MS = 60_000

/** $ per million tokens: plain input, and a cache read. A cold message writes the 1h cache at 2x input. */
const MODELS = [
  { id: 'fable', input: 10, read: 0.25 },
  { id: 'opus', input: 4, read: 0.2 },
  { id: 'sonnet', input: 2, read: 0.2 },
  { id: 'haiku', input: 0.5, read: 0.05 }
]
let showCost = true
let timer: Timer | undefined
// The classic resume event may arrive before session.start, so hold its facts until start consumes them.
let seeded: CacheFacts | null | undefined

/** Which row of the price table a model id belongs to, e.g. `claude-sonnet-5-5` -> sonnet. */
const familyOf = (model: string | null | undefined) =>
  MODELS.find(m => (model ?? '').toLowerCase().includes(m.id)) ?? null

const short = (n: number) => n < 1000 ? `${n}` : n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`
const usd = (n: number) => `$${n.toFixed(2)}`

/** A reading from a resumed or forked session, whose last reply was `seconds` ago. */
async function fromResume ($: EngineInterface, event: { seconds_since_last_response?: number; context_tokens?: number; model?: string }) {
  if (typeof event.seconds_since_last_response !== 'number') return null
  const context = (await $.session.usage()).context
  return {
    lastAt: await $.clock.now() - event.seconds_since_last_response * 1000,
    tokens: typeof event.context_tokens === 'number' ? event.context_tokens : 0,
    window: context.window || 0,
    model: typeof event.model === 'string' ? event.model : null
  }
}

export const register: Register = (on, options) => {
  showCost = options.showCost !== false
  seeded = undefined

  on('session.start', async ($, e, next) => {
    timer?.cancel()
    if (seeded !== undefined) {
      await update($, cache, () => seeded ?? null)
      seeded = undefined
    } else {
      await update($, cache, () => null)
    }
    timer = $.clock.every(TICK_MS, () => $.ui.invalidate('ui.render'))
    return next(e)
  })

  on('session.end', ($, e, next) => {
    timer?.cancel()
    timer = undefined
    return next(e)
  })

  // A request's exact start stamps the cache clock; a subagent's own request does not touch this one.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      const now = await $.clock.now()
      await update($, cache, c => ({
        lastAt: now,
        tokens: c?.tokens ?? 0,
        window: c?.window ?? 0,
        model: e.model ?? c?.model ?? null
      }))
    }
    yield* next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    const now = await $.clock.now()
    const context = (await $.session.usage()).context
    await update($, cache, c => ({
      // A turn without a step of its own still counts from its end.
      lastAt: c !== null && now - c.lastAt <= e.durationMs ? c.lastAt : now,
      tokens: context.tokens && context.tokens > 0 ? context.tokens : c?.tokens ?? 0,
      window: context.window || c?.window || 0,
      model: e.usage?.model ?? c?.model ?? null
    }))
    return result
  })

  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    if (e.source === 'resume' || e.source === 'fork') {
      const facts = await fromResume($, e)
      seeded = facts
      await update($, cache, () => facts)
    } else if (e.source === 'clear' || e.source === 'compact') {
      seeded = null
      await update($, cache, () => null)
    }
    return result
  }).catch(($, e, next) => next(e)) // seeding never holds up the session

  // One short text line above the prompt. No SVG, no embedded font, no card: the countdown and the
  // estimate are computed from the figures already held in the atom.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) return next(e)
    const [facts, now] = await Promise.all([read($, cache), $.clock.now()])
    if (facts === null || facts.lastAt <= 0) return next(e)

    const idle = Math.max(0, now - facts.lastAt)
    const warm = idle < TTL_MS
    const model = familyOf(facts.model)
    const cost = model === null || facts.tokens <= 0 ? null
      : (facts.tokens / 1e6) * (warm ? model.read : model.input * 2)
    const text = warm
      ? `cache ${Math.max(0, TTL_MIN - Math.floor(idle / 60_000))}m left`
      : showCost && cost !== null
        ? `cache cold · ${usd(cost)} next`
        : `cache cold · ${short(facts.tokens)} to re-cache`
    const beneath = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Box key="cache-meter" width={e.props.bodyColumns}>
          <Text color={warm ? 'success' : 'warning'} dimColor={warm}>{text}</Text>
        </Box>
        {beneath}
      </Box>
    )
  })
}
