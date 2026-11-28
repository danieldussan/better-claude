import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderNode, SessionContextUsage, Timer } from 'claude-code'

import type { Fill } from '../types'

const SYNC_MS = 2000

const percent = atom({ plugin: 'context-meter', key: 'percent' } as const, null as Fill)

/** Counts as the other meters show them: 116k of 200k, rather than a long integer. */
const short = (n: number) => {
  const rounded = Math.round(n)
  if (rounded < 1000) return `${rounded}`
  if (rounded < 1_000_000) return `${Math.round(rounded / 1000)}k`
  return `${(rounded / 1_000_000).toFixed(1)}M`
}

// From the options: compact counts by default, full counts when asked.
let exactTokens = false
const format = (n: number) => exactTokens ? Math.round(n).toLocaleString('en-US') : short(n)

// One count at a time: a check that comes while one runs leaves it be.
let isCounting = false
let lastFill: Fill = null
let timer: Timer | undefined
// A resume or a fork brings its own token count; keep it across the two start events.
// While that count is on screen, the timer must not replace it with an estimate.
let resumeFill: Fill = null
let fromResume = false

/** Whether a drawing beneath shows nothing: no text, no control (the engine's own node is empty). */
function isBlank (node: RenderNode | undefined): boolean {
  if (node === undefined || node === null) return true
  if (typeof node === 'string') return node.trim() === ''
  return (node.type === 'Box' || node.type === 'Text') && (node.children ?? []).every(isBlank)
}

/** Writes the fill when it differs from the one shown (an equal write would redraw for nothing). */
async function show ($: EngineInterface, next: Fill) {
  if (lastFill?.value === next?.value && lastFill?.isEstimate === next?.isEstimate &&
      lastFill?.tokens === next?.tokens && lastFill?.window === next?.window) return
  lastFill = next
  await update($, percent, () => next)
}

/**
 * A resumed or forked session says how big its context already was (`context_tokens`). That is the
 * engine's own count, so it shows at once without the /context-style count a fresh session needs.
 */
async function seedFromResume ($: EngineInterface, event: { context_tokens?: number }) {
  const tokens = typeof event.context_tokens === 'number' ? event.context_tokens : 0
  if (tokens <= 0) return null
  const window = (await $.session.usage()).context.window
  if (typeof window !== 'number' || window <= 0) return null
  return { value: (tokens / window) * 100, tokens, window, isEstimate: false } as Fill
}

/**
 * Takes the engine's figure; while it has none (no response yet in this window: a fresh, resumed,
 * compacted or rewound session), counts the window once as /context does, and keeps that estimate
 * until the next response. `canCount` false only takes a figure (the start, which counting would hold up).
 */
async function sync ($: EngineInterface, context: SessionContextUsage, canCount: boolean) {
  if (context.percent !== undefined) {
    fromResume = false
    return show($, {
      value: context.percent,
      tokens: typeof context.tokens === 'number' ? context.tokens : undefined,
      window: typeof context.window === 'number' ? context.window : undefined,
      isEstimate: false
    })
  }
  if (fromResume || lastFill?.isEstimate || !canCount || isCounting) return

  isCounting = true
  try {
    const full = (await $.session.usage({ breakdown: 'full' })).context
    const breakdown = full.breakdown as { percentage: number; tokens?: number } | undefined
    if (breakdown === undefined) return show($, null)
    const window = typeof full.window === 'number' ? full.window : context.window
    const tokens = typeof breakdown.tokens === 'number' ? breakdown.tokens
      : typeof window === 'number' ? (window * breakdown.percentage) / 100
        : undefined
    await show($, { value: breakdown.percentage, tokens, window, isEstimate: true })
  } finally {
    isCounting = false
  }
}

export const register: Register = (on, options) => {
  const warnAt = typeof options.warnAt === 'number' ? options.warnAt : 50
  const dangerAt = typeof options.dangerAt === 'number' ? options.dangerAt : 75
  exactTokens = options.exactTokens === true
  const colorFor = (value: number) => (value >= dangerAt ? 'error' : value >= warnAt ? 'warning' : undefined)
  isCounting = false
  lastFill = null
  resumeFill = null
  fromResume = false
  timer?.cancel()
  timer = undefined

  on('session.start', async ($, e, next) => {
    timer?.cancel()
    isCounting = false
    lastFill = null
    await update($, percent, () => null)
    const context = (await $.session.usage()).context
    await sync($, context, false)
    // The classic resume event may have arrived before this one; use its count when the engine has no figure.
    if (resumeFill !== null) {
      if (context.percent === undefined) {
        fromResume = true
        await show($, resumeFill)
      }
      resumeFill = null
    }
    // A resume or a rewind changes the fill without a measurement, so the meter reads the figure
    // again (the plain call is free) and counts when the engine has none.
    timer = $.clock.every(SYNC_MS, async () => { await sync($, (await $.session.usage()).context, true) })
    return next(e)
  })

  on('session.end', ($, e, next) => {
    timer?.cancel()
    timer = undefined
    return next(e)
  })

  // A resume or a fork brings the context size it had at the last reply. A clear or a compaction
  // drops every reading, so the next check counts again as it did before.
  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    if (e.source === 'resume' || e.source === 'fork') {
      if (lastFill === null || lastFill.isEstimate) {
        const seeded = await seedFromResume($, e)
        resumeFill = seeded
        if (seeded !== null) {
          fromResume = true
          await show($, seeded)
        }
      }
    } else if (e.source === 'clear' || e.source === 'compact') {
      lastFill = null
      resumeFill = null
      fromResume = false
      await update($, percent, () => null)
    }
    return result
  }).catch(($, e, next) => next(e)) // a resume that fails to seed never holds up the session

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) await sync($, e.context, true)
    return next(e)
  })

  // Right above the prompt's top line, at its right end; what the engine and other plugins draw there stays above it.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const [fill, beneath] = await Promise.all([read($, percent), next(e)])
    if (fill === null) return beneath

    const { Box, Text } = $.ui.resolve(e)
    const color = colorFor(fill.value)
    const detail = fill.tokens !== undefined && fill.window !== undefined
      ? ` · ${format(fill.tokens)}/${format(fill.window)}`
      : ''

    return (
      <Box flexDirection="column">
        {isBlank(beneath) ? null : beneath}
        <Box key="context-meter" width={e.props.bodyColumns} justifyContent="flex-end">
          <Text color={color} dimColor={color === undefined}>context {fill.isEstimate ? '~' : ''}{Math.round(fill.value)}%</Text>
          {detail === '' ? null : <Text dimColor>{detail}</Text>}
        </Box>
      </Box>
    )
  })
}
