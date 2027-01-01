import { type IncomeDocFacts, incomeDocGate } from '@/lib/incomeDocSteps';
import { fetchMyPapers } from '@/lib/papersApi';
import { papersCanSend } from '@/lib/papersStep';

/**
 * Their newest paper waits to be read: would the loan form let the request go out now? It asks two things, so both must
 * say yes: the papers step (papersCanSend), and then the income step (incomeDocGate), where a paper nobody has read counts
 * only when the server holds the request until we have read it (holdUnread). Without that it is only yes with an older
 * proof that covers this amount, or an amount that needs none.
 * Not sure (no amount, or the papers could not be asked) = no: never promise a send the form then stops. Never throws.
 */
export const canSendWhileWaiting = async (amount: number | null, facts: IncomeDocFacts): Promise<boolean> => {
   if (!amount || !incomeDocGate(amount, facts).ok) return false;
   const papers = await fetchMyPapers('', amount);
   return papers !== null && papersCanSend(papers);
};
