// Mod tests, run against the engine itself: `claude plugin test .`
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} }

/** The files the engine can read; the session's cwd, and the node the engine draws in the band. */
function world (on: On, files: Record<string, string>, cwd = '/repo/app') {
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: cwd }))
  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('fs.read', ($, e) => {
    const value = files[e.path]
    return value === undefined ? { deny: `ENOENT: ${e.path}` } : { value }
  })
  on('ui.render', ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    return <Box key="engine"><Text>[Image #1] hover to preview</Text></Box>
  })
}

const startSession = ($: Engine, cwd = '/repo/app') => $.session.start({ cwd, surface: 'terminal', isInteractive: true })
const turnEnd = ($: Engine) => $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
const band = ($: Engine, props: Partial<typeof BAND> = {}) =>
  $.ui.mount({ plugin: 'git-branch', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, ...props } })

test('shows the branch at start, looking up from the session directory', async ($, on) => {
  world(on, { '/repo/.git/HEAD': 'ref: refs/heads/main\n' })
  await startSession($)
  expect(await (await band($)).find({ type: 'Text', text: '⎇ main' })).toBeDefined()
})

test('shows a short id on a detached HEAD', async ($, on) => {
  world(on, { '/repo/.git/HEAD': '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b\n' })
  await startSession($)
  expect(await (await band($)).find({ type: 'Text', text: '⎇ 1a2b3c4' })).toBeDefined()
})

test('follows a worktree pointer to its own HEAD', async ($, on) => {
  world(on, {
    '/work/.git': 'gitdir: /repo/.git/worktrees/wt\n',
    '/repo/.git/worktrees/wt/HEAD': 'ref: refs/heads/feature\n'
  }, '/work')
  await startSession($, '/work')
  expect(await (await band($)).find({ type: 'Text', text: '⎇ feature' })).toBeDefined()
})

test('updates after a turn that checks out another branch', async ($, on) => {
  const files = { '/repo/.git/HEAD': 'ref: refs/heads/main\n' }
  world(on, files)
  await startSession($)
  expect(await (await band($)).find({ type: 'Text', text: '⎇ main' })).toBeDefined()
  files['/repo/.git/HEAD'] = 'ref: refs/heads/feature\n'
  await turnEnd($)
  const ui = await band($)
  expect(await ui.find({ type: 'Text', text: '⎇ feature' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '⎇ main' })).toBeUndefined()
})

test('shows nothing outside a git repository', async ($, on) => {
  world(on, {})
  await startSession($)
  expect(await (await band($)).find({ key: 'git-branch' })).toBeUndefined()
})

test('keeps what the engine draws below the branch', async ($, on) => {
  world(on, { '/repo/.git/HEAD': 'ref: refs/heads/main\n' })
  await startSession($)
  const ui = await band($)
  expect(await ui.find({ key: 'engine' })).toBeDefined()
})

test('yields the band to a survey', async ($, on) => {
  world(on, { '/repo/.git/HEAD': 'ref: refs/heads/main\n' })
  await startSession($)
  expect(await (await band($, { hasSurvey: true })).find({ key: 'git-branch' })).toBeUndefined()
})
