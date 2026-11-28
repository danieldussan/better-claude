/** What the band knows about the last request and the context it left in the prompt cache. */
export type CacheFacts = { lastAt: number; tokens: number; window: number; model: string | null }

declare module 'claude-code' {
  interface PluginState {
    'cache-meter': { cache: CacheFacts | null }
  }
}
