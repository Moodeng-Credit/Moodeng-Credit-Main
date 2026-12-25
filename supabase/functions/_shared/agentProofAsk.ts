// The database side of agentProof.ts: their histories, and the link the checker makes by itself.
import { agentItems, type HistoryDoc, type Picked, pickPayments } from './agentProof.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type AgentRows = { docs: HistoryDoc[]; merchants: string[]; ask: boolean };
export const loadAgentRows = async (svc: Svc, userId: string): Promise<AgentRows> => {
   const { data, error } = await svc.rpc('agent_proof_rows', { p_user: userId });
   if (error) throw new Error(`agent proof rows: ${error.message}`);
   const r = (data ?? {}) as Partial<AgentRows>;
   return { docs: Array.isArray(r.docs) ? r.docs : [], merchants: Array.isArray(r.merchants) ? r.merchants : [], ask: r.ask === true };
};

/** What we would ask this agent about. Null = nothing: switched off, asked before, or no casino money in their history. */
export const agentPicks = async (svc: Svc, userId: string): Promise<Picked | null> => {
   const { docs, merchants, ask } = await loadAgentRows(svc, userId);
   if (!ask) return null;
   const picked = pickPayments(docs, merchants);
   return agentItems(picked) ? picked : null;
};

/** Makes the link and sends it. False = the database said no (somebody decided meanwhile, or it is out already). */
export const askAgent = async (svc: Svc, userId: string, picked: Picked): Promise<boolean> => {
   const { data, error } = await svc.rpc('start_agent_proof', { p_user: userId, p_items: agentItems(picked) });
   if (error) throw new Error(`agent proof: ${error.message}`);
   return !!data;
};
