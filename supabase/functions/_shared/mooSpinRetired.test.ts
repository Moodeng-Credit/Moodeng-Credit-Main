import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { handleSpinMessage } from './messengerSpinReply.ts';

// Moo-Spin retired for borrowers (spec 6s, 2026-11-30): a borrower's SPIN is never answered with the wheel (it goes
// on to the support inbox, where a person answers); the call reminders never mention a spin. Made-up ids.

// A service client stand-in: the wheel's mode and who is on the team. Records every table read.
const svc = (mode: string, team: string[]) => {
   const reads: string[] = [];
   const query = (table: string) => {
      const filters: Record<string, unknown> = {};
      const q = {
         select: () => q,
         eq: (col: string, v: unknown) => {
            filters[col] = v;
            return q;
         },
         maybeSingle: () => {
            reads.push(table);
            if (table === 'telegram_bot_settings') return Promise.resolve({ data: { value: JSON.stringify({ mode }) } });
            if (table === 'admin_users')
               return Promise.resolve({ data: team.includes(String(filters.user_id)) ? { user_id: filters.user_id } : null });
            return Promise.resolve({ data: null });
         }
      };
      return q;
   };
   return { client: { from: query }, reads };
};

Deno.test('a borrower typing SPIN: not answered here (handed to the support inbox), in every mode', async () => {
   for (const mode of ['on', 'team', 'off']) {
      const s = svc(mode, ['admin-1']);
      assertEquals(await handleSpinMessage(s.client, 'borrower-1', 'contact-1', 'SPIN'), false, mode);
      assertEquals(await handleSpinMessage(s.client, 'borrower-1', 'contact-1', 'spin payday'), false, mode);
      // never reached the campaign lookup or a send
      assert(!s.reads.includes('spin_campaigns'), mode);
   }
});

Deno.test('not a SPIN message at all: untouched (false, nothing read)', async () => {
   const s = svc('on', []);
   assertEquals(await handleSpinMessage(s.client, 'borrower-1', 'contact-1', 'hello po'), false);
   assertEquals(s.reads.length, 0);
});

Deno.test('the call reminders never mention a spin (index passes false, whatever the wheel mode)', async () => {
   const src = await Deno.readTextFile(new URL('../video-call-reminders/index.ts', import.meta.url));
   assert(src.includes('gameInvite(buildWaitGameUrl(u), false)'));
   assert(!src.includes('spinOnThisRun'));
});
