/**
 * Cards v2 (the painted "cards v2" look for the limit, spin, medal, earn, which-loan and fee cards) ships dark
 * behind one client flag: VITE_CARDS_V2=true (needs a rebuild). Anything else = today's markup, unchanged.
 * Presentation only: every data path, rule, analytics event and test id stays where it was.
 * Read at call time (not at import), so tests can stub it.
 */
export const isCardsV2Enabled = (): boolean => import.meta.env.VITE_CARDS_V2 === 'true';
