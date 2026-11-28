// Mod tests, run against the engine itself: `claude plugin test .`
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const NOW = Date.parse('2026-11-27T12:00:00Z')
const WINDOW = 200_000
const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} }

/** The clock, the context size the engine reports, and the engine's own node under the band. */
function world (on: On, tokens = 0) {
  const clock = mock.clock(on, { now: NOW })
  const live = { tokens }
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.end', ($, e) => ({ sessionId: e.sessionId }))
  on('classic.SessionStart', () => ({}))
  on('turn.step', async function* ($, e) {
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [] } as never
  })
  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('session.usage', () => ({ value: { startedAt: NOW, context: { window: WINDOW, tokens: live.tokens }, rateLimits: [] } as never }))
  on('ui.render', ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    return <Box key="engine"><Text>below</Text></Box>
  })
  return { clock, live }
}

const startSession = ($: Engine) => $.session.start({ cwd: '/project', surface: 'terminal', isInteractive: true })
const step = async ($: Engine, agentId?: string) => {
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'claude-sonnet-5-5', messageCount: 1, agentId })) void _
}
const turnEnd = ($: Engine, agentId?: string) =>
  $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer', agentId })
const band = ($: Engine, props: Partial<typeof BAND> = {}) =>
  $.ui.mount({ plugin: 'cache-meter', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, ...props } })

test('shows nothing before the first request', async ($, on) => {
  world(on)
  await startSession($)
  expect(await (await band($)).find({ key: 'cache-meter' })).toBeUndefined()
})

test('a finished turn starts the warm hour', async ($, on) => {
  const w = world(on, 245_000)
  await startSession($)
  await step($)
  await turnEnd($)
  expect(await (await band($)).find({ type: 'Text', text: 'cache 60m left' })).toMatchObject({ props: { color: 'success' } })
})

test('the countdown follows the clock', async ($, on) => {
  const w = world(on, 245_000)
  await startSession($)
  await step($)
  await turnEnd($)
  await w.clock.advance(45 * 60_000)
  expect(await (await band($)).find({ type: 'Text', text: 'cache 15m left' })).toBeDefined()
})

test('an hour later it shows what the next message costs', async ($, on) => {
  const w = world(on, 245_000)
  await startSession($)
  await step($)
  await turnEnd($)
  await w.clock.advance(61 * 60_000)
  const ui = await band($)
  expect(await ui.find({ type: 'Text', text: 'cache cold · $0.98 next' })).toMatchObject({ props: { color: 'warning' } })
})

test('shows the tokens to re-cache when the cost is turned off', { options: { showCost: false } }, async ($, on) => {
  const w = world(on, 245_000)
  await startSession($)
  await step($)
  await turnEnd($)
  await w.clock.advance(61 * 60_000)
  expect(await (await band($)).find({ type: 'Text', text: 'cache cold · 245k to re-cache' })).toBeDefined()
})

test('a resumed session seeds the clock from its last reply', async ($, on) => {
  world(on, 100_000)
  await startSession($)
  await $.classic.SessionStart({ source: 'resume', seconds_since_last_response: 120, context_tokens: 100_000, model: 'claude-opus-4-6' } as never)
  expect(await (await band($)).find({ type: 'Text', text: 'cache 58m left' })).toBeDefined()
})

test('a /clear drops the reading', async ($, on) => {
  world(on, 245_000)
  await startSession($)
  await step($)
  await turnEnd($)
  await $.classic.SessionStart({ source: 'clear' })
  expect(await (await band($)).find({ key: 'cache-meter' })).toBeUndefined()
})

test("a subagent's turn does not warm this cache", async ($, on) => {
  world(on, 245_000)
  await startSession($)
  await step($, 'sub-1')
  await turnEnd($, 'sub-1')
  expect(await (await band($)).find({ key: 'cache-meter' })).toBeUndefined()
})

test('keeps what the engine draws below the line', async ($, on) => {
  world(on, 100_000)
  await startSession($)
  await step($)
  await turnEnd($)
  const ui = await band($)
  expect(await ui.find({ key: 'engine' })).toBeDefined()
})

test('yields the band to a survey', async ($, on) => {
  world(on, 100_000)
  await startSession($)
  await step($)
  await turnEnd($)
  expect(await (await band($, { hasSurvey: true })).find({ key: 'cache-meter' })).toBeUndefined()
})
