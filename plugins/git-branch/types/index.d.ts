/** The branch the session is on, or null outside a git repository. */
declare module 'claude-code' {
  interface PluginState {
    'git-branch': { branch: string | null }
  }
}
