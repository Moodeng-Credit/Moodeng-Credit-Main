// Harness: the real gate helpers, with a fixed gate (pre-screened, team said good, Facebook connected).
export * from '@W/hooks/usePreKycGate';
export function usePreKycGate() {
   return { isGated: true, isLoading: false, v2: null, prescreen: { on_path: true, status: 'graded' as const, decision: 'good' as const, done: true } };
}
