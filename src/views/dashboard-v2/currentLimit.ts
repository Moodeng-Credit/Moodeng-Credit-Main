import { createContext, useContext } from 'react';

// The limit a borrower has right now, for a card further down the home (the claim card shows it before the tap). Null =
// not known: then no number. Never a raise that still waits.
const CurrentLimitContext = createContext<number | null>(null);

export const CurrentLimitProvider = CurrentLimitContext.Provider;
export const useCurrentLimit = (): number | null => useContext(CurrentLimitContext);
