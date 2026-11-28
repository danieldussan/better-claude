import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

const branch = atom({ plugin: 'git-branch', key: 'branch' } as const, null as string | null)

const MAX_DEPTH = 32

/** The text of a file, or undefined where the engine refuses to read it. */
async function textAt ($: EngineInterface, path: string) {
  const value = await $.fs.read(path).catch(() => undefined)
  return typeof value === 'string' ? value : undefined
}

/** A branch name from HEAD: a ref under refs/heads, any other ref, or a short detached id. */
function nameOf (head: string): string | null {
  const value = head.trim()
  const named = /^ref:\s*refs\/heads\/(.+)$/.exec(value)?.[1]
  if (named) return named
  if (value.startsWith('ref:')) return value.slice(4).split('/').pop() || null
  return /^[0-9a-f]{7,40}$/i.test(value) ? value.slice(0, 7) : null
}

/** Where the directory's git dir was found once; null outside a repository. */
const found = new Map<string, string | null>()

/**
 * Finds the git dir from the session's directory or a parent once, then keeps it. A git worktree
 * keeps a `.git` *file* pointing at its own git dir, so that pointer is followed too.
 */
async function locate ($: EngineInterface, cwd: string) {
  const known = found.get(cwd)
  if (known !== undefined) return known
  let dir = cwd.replace(/\/+$/, '') || '/'
  let root: string | null = null
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    if (await textAt($, `${dir}/.git/HEAD`) !== undefined) {
      root = `${dir}/.git`
      break
    }
    const pointer = await textAt($, `${dir}/.git`)
    const gitdir = pointer === undefined ? undefined : /^gitdir:\s*(.+)$/m.exec(pointer.trim())?.[1]
    if (gitdir !== undefined) {
      const at = gitdir.startsWith('/') ? gitdir : `${dir}/${gitdir}`
      if (await textAt($, `${at}/HEAD`) !== undefined) {
        root = at
        break
      }
    }
    const parent = dir.slice(0, dir.lastIndexOf('/'))
    if (parent === '' || parent === dir) break
    dir = parent || '/'
  }
  found.set(cwd, root)
  return root
}

/**
 * One file read per turn, no git process, no command output to parse and no timer: the branch is
 * looked at at start and after each turn, which is when an agent could have checked out another one.
 */
async function branchOf ($: EngineInterface, cwd: string): Promise<string | null> {
  const root = await locate($, cwd)
  if (root === null) return null
  const head = await textAt($, `${root}/HEAD`)
  return head === undefined ? null : nameOf(head)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    found.clear() // a new session may start in another directory or repository
    const name = await branchOf($, e.cwd)
    await update($, branch, () => name)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const name = await branchOf($, await $.session.cwd())
    if (name !== await read($, branch)) await update($, branch, () => name)
    return next(e)
  })

  // One short dim line above the prompt, at its left end; the context meter stays at the right end
  // of the line below it. Anything the engine or another plugin draws in the band stays below.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) return next(e)
    const name = await read($, branch)
    if (name === null) return next(e)
    const beneath = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Box key="git-branch" width={e.props.bodyColumns}>
          <Text dimColor>⎇ {name}</Text>
        </Box>
        {beneath}
      </Box>
    )
  })
}
