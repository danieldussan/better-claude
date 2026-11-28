/**
 * The context window's fill, 0 to 100: the engine's figure from the last response, or, while it has
 * none (a fresh, resumed, compacted or rewound session), /context's count of it (`isEstimate`).
 * `tokens` and `window` are the counts behind the percentage when the engine reports them.
 * null when there is neither.
 */
export type Fill = { value: number; tokens?: number; window?: number; isEstimate: boolean } | null

declare module 'claude-code' {
  interface PluginState {
    'context-meter': { percent: Fill }
  }
}
