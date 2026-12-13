/**
 * Which red badges an income proof gets. A document is red ("risk") for fraud signs OR for gambling in the history
 * (flag code 'gambling'). Gambling alone is not fraud, so it must not say "fraud signs".
 * Red with no flags to look at (missing, empty, not loaded) keeps the old label: fraud.
 */
export function redLabels(risk: string | null | undefined, flags: unknown): { fraud: boolean; gambling: boolean } {
   if (risk !== 'red') return { fraud: false, gambling: false };
   const red = Array.isArray(flags)
      ? flags.filter((f): f is { code?: unknown } => !!f && typeof f === 'object' && (f as { severity?: unknown }).severity === 'red')
      : [];
   const gambling = red.some((f) => f.code === 'gambling');
   const other = red.some((f) => f.code !== 'gambling');
   return { fraud: other || !gambling, gambling };
}
