// When did a person on the team last write to this borrower by hand, and when did the Page last send them anything? Read
// from Meta's own copy of the chat. SendPulse's chat log, which this was read from before, no longer gets what we send or
// type since Messenger moved to our own app: it answered "nobody typed" for everyone, so the bots talked over the team
// (2026-12-25). _shared/sendpulse.ts asks here first.
import { isMetaPsid } from './metaInbound.ts';
import { envServiceClient } from './messengerDirect.ts';
import { ownReadMode, type PageOutgoing } from './metaConversation.ts';
import { readPageOutgoing } from './metaMessenger.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type PageTypedDeps = {
   svc: () => Promise<Svc | null>;
   read: (svc: Svc, psid: string, size: number) => Promise<PageOutgoing | null>;
};

/**
 * 'unreadable' = we should know but could not read it now (callers stay quiet and look again later). null = not this
 * way: switch messenger_own_read off, no Facebook id on file, or no database client; the caller asks the old log.
 */
export type PageTyped = PageOutgoing | 'unreadable' | null;

export const pageOutgoingWith = async (deps: PageTypedDeps, contactId: string, size: number): Promise<PageTyped> => {
   const svc = await deps.svc();
   if (!svc) return null;
   const [{ data: mode, error: modeError }, { data: psid, error: psidError }] = await Promise.all([
      svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_own_read').maybeSingle(),
      svc.rpc('messenger_psid_for', { p_id: contactId })
   ]);
   if (modeError || psidError) return 'unreadable';
   if (ownReadMode((mode as { value?: string } | null)?.value) !== 'on' || !isMetaPsid(psid)) return null;
   return (await deps.read(svc, psid as string, size)) ?? 'unreadable';
};

const real: PageTypedDeps = { svc: envServiceClient, read: readPageOutgoing };

// One borrower's message is looked at by several bots within a second: they share one read (Meta refuses bursts).
const KEEP_MS = 20_000;
const kept = new Map<string, { at: number; answer: Promise<PageTyped> }>();

/** One contact's chat. Never throws. */
export const pageOutgoingFor = (contactId: string, size = 40): Promise<PageTyped> => {
   const key = `${contactId}:${size}`;
   const now = Date.now();
   for (const [k, v] of kept) if (now - v.at >= KEEP_MS) kept.delete(k);
   const before = kept.get(key);
   if (before) return before.answer;
   const answer = pageOutgoingWith(real, contactId, size).catch((err): PageTyped => {
      console.error('[page typed] read threw', err instanceof Error ? err.message : err);
      return 'unreadable';
   });
   kept.set(key, { at: now, answer });
   // A failed read is not kept: the next one tries again.
   answer.then((a) => {
      if (a === 'unreadable' && kept.get(key)?.answer === answer) kept.delete(key);
   });
   return answer;
};
