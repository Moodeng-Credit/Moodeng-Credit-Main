import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   CLAIM_URL,
   type EarnedSendDeps,
   type ProofNeed,
   limitEarnedMessengerText,
   limitEarnedProofMessengerText,
   limitEarnedProofWhatsAppLine,
   proofAskLine,
   proofNeedOf,
   limitEarnedWhatsAppLine,
   limitUpFirstName,
   limitUpLang,
   limitUpMessengerText,
   limitUpWhatsAppLine,
   sendLimitEarnedOnce
} from './limitUpMessage.ts';
import { cleanTemplateParam } from './metaMessenger.ts';

Deno.test('limit-up: language and first name', () => {
   assertEquals(limitUpLang('fil'), 'fil');
   assertEquals(limitUpLang('tl-PH'), 'fil');
   assertEquals(limitUpLang('en'), 'en');
   assertEquals(limitUpLang(null), 'en');
   assertEquals(limitUpFirstName({ display_name: 'Maria Clara Santos' }), 'Maria');
   assertEquals(limitUpFirstName({ display_name: ' ', facebook_name: null, username: 'juan99' }), 'juan99');
   assertEquals(limitUpFirstName({}), 'there');
});

Deno.test('limit-up: Messenger text names both limits', () => {
   const text = limitUpMessengerText('Maria', 25, 35, 'en');
   assertStringIncludes(text, '$35');
   assertStringIncludes(text, '$25');
   assertStringIncludes(limitUpMessengerText('Maria', 25, 35, 'fil'), 'Tumaas');
});

Deno.test('limit-up: WhatsApp line survives template cleaning (no $)', () => {
   const line = cleanTemplateParam(limitUpWhatsAppLine(25, 35, 'en'));
   assertEquals(line.includes('$'), false);
   assertStringIncludes(line, '25 USDC to 35 USDC');
});

// ── "Your raise is waiting. Tap to claim" (spec 6p; review 2026-11-30, S10) ──

Deno.test('raise waiting: the link goes to the dashboard (where the Claim card is), in both languages and on both channels', () => {
   assertEquals(CLAIM_URL, 'https://moodeng.app/dashboard');
   assertEquals(limitEarnedMessengerText('Maria', 'en'), '🎁 Maria, a credit limit increase is waiting for you. Tap to claim: https://moodeng.app/dashboard');
   assertEquals(limitEarnedMessengerText('Maria', 'fil'), '🎁 Maria, may naghihintay kang dagdag sa credit limit. I-tap para i-claim: https://moodeng.app/dashboard');
   for (const lang of ['en', 'fil'] as const) {
      const line = cleanTemplateParam(limitEarnedWhatsAppLine(lang));
      assertStringIncludes(line, 'moodeng.app/dashboard');
      assertStringIncludes(line, 'Claim');
      assertEquals(line.includes('$'), false);
      // Never the bare home page.
      assertEquals(/moodeng\.app(?!\/dashboard)/.test(line), false);
      assertEquals(/moodeng\.app(?!\/dashboard)/.test(limitEarnedMessengerText('Maria', lang)), false);
   }
});

Deno.test('raise waiting: the +$1 for repaying (repay) and the every-3 extra (streak) have their own words; others as before', () => {
   assertEquals(
      limitEarnedMessengerText('Maria', 'en', 'repay'),
      '🎁 Thank you for paying, Maria! A credit limit increase is waiting for you. Tap to claim: https://moodeng.app/dashboard'
   );
   assertEquals(
      limitEarnedMessengerText('Maria', 'fil', 'streak'),
      '🎁 3 beses on time, Maria! May naghihintay kang extra na dagdag sa credit limit. I-tap para i-claim: https://moodeng.app/dashboard'
   );
   assertEquals(limitEarnedMessengerText('Maria', 'en', 'spin'), limitEarnedMessengerText('Maria', 'en'));
   for (const lang of ['en', 'fil'] as const) {
      for (const source of ['repay', 'streak']) {
         const line = cleanTemplateParam(limitEarnedWhatsAppLine(lang, source));
         assertEquals(line, limitEarnedWhatsAppLine(lang, source));
         assertEquals(line.includes('$'), false);
         assertStringIncludes(line, 'moodeng.app/dashboard');
      }
   }
});

// A made-up claim row and two made-up channels: what was called, in order.
const world = (
   over: {
      told?: boolean;
      claimed?: boolean;
      missing?: boolean;
      messenger?: 'ok' | 'outside' | 'throws' | 'none';
      whatsapp?: 'ok' | 'fails' | 'none';
      /** Our own reading of the 24-hour window; left out = not given to the sender. */
      window?: 'open' | 'closed';
   } = {}
) => {
   const row = { told: over.told ?? false, claimed: over.claimed ?? false };
   const calls: string[] = [];
   const deps: EarnedSendDeps = {
      reserve: () => {
         calls.push('reserve');
         if (over.missing) return Promise.resolve('not_found');
         if (row.claimed) return Promise.resolve('already_claimed');
         if (row.told) return Promise.resolve('already_told');
         row.told = true;
         return Promise.resolve('reserved');
      },
      release: () => {
         calls.push('release');
         row.told = false;
         return Promise.resolve();
      },
      sendMessenger:
         (over.messenger ?? 'ok') === 'none'
            ? null
            : () => {
                 calls.push('messenger');
                 if (over.messenger === 'throws') return Promise.reject(new Error('network down'));
                 return Promise.resolve(over.messenger === 'outside' ? { ok: false, reason: 'send_failed' } : { ok: true });
              },
      sendWhatsApp:
         (over.whatsapp ?? 'ok') === 'none'
            ? null
            : () => {
                 calls.push('whatsapp');
                 return Promise.resolve(over.whatsapp === 'fails' ? { ok: false, reason: 'template_rejected' } : { ok: true });
              }
   };
   if (over.window) {
      deps.messengerOpen = () => {
         calls.push(`window ${over.window}`);
         return Promise.resolve(over.window === 'open');
      };
   }
   return { row, calls, deps };
};

Deno.test('raise waiting: inside the 24-hour window it goes out on Messenger ONLY (WhatsApp is not used)', async () => {
   const w = world();
   const out = await sendLimitEarnedOnce(w.deps);
   assertEquals(out, { sent: 'messenger', messenger: 'sent', whatsapp: 'not needed' });
   assertEquals(w.calls, ['reserve', 'messenger']);
   assertEquals(w.row.told, true);
});

Deno.test('raise waiting: outside the window (Messenger not delivered) it goes out on WhatsApp ONLY', async () => {
   const w = world({ messenger: 'outside' });
   const out = await sendLimitEarnedOnce(w.deps);
   assertEquals(out.sent, 'whatsapp');
   assertEquals(out.messenger, 'not sent (outside 24h)');
   assertEquals(out.whatsapp, 'sent');
   assertEquals(w.calls, ['reserve', 'messenger', 'whatsapp']);
});

Deno.test('raise waiting: no Messenger at all -> WhatsApp; no WhatsApp and Messenger closed -> nothing, and the row is given back', async () => {
   const onlyWa = world({ messenger: 'none' });
   assertEquals((await sendLimitEarnedOnce(onlyWa.deps)).sent, 'whatsapp');
   assertEquals(onlyWa.calls, ['reserve', 'whatsapp']);
   const nothing = world({ messenger: 'outside', whatsapp: 'none' });
   const out = await sendLimitEarnedOnce(nothing.deps);
   assertEquals(out, { sent: null, reason: 'not_delivered', messenger: 'not sent (outside 24h)', whatsapp: 'no WhatsApp' });
   assertEquals(nothing.calls, ['reserve', 'messenger', 'release']);
   assertEquals(nothing.row.told, false);
   const bothFail = world({ messenger: 'throws', whatsapp: 'fails' });
   const failed = await sendLimitEarnedOnce(bothFail.deps);
   assertEquals(failed.sent, null);
   assertEquals(failed.whatsapp, 'not sent (template_rejected)');
   assertEquals(bothFail.calls, ['reserve', 'messenger', 'whatsapp', 'release']);
});

Deno.test('raise waiting: ONCE per earned raise: a second call for the same claim sends nothing on any channel', async () => {
   const w = world();
   assertEquals((await sendLimitEarnedOnce(w.deps)).sent, 'messenger');
   const again = await sendLimitEarnedOnce(w.deps);
   assertEquals(again, { sent: null, reason: 'already_told', messenger: 'not tried', whatsapp: 'not tried' });
   assertEquals(w.calls, ['reserve', 'messenger', 'reserve']);
   // Two calls at the same moment: the row can only be taken once.
   const race = world({ messenger: 'outside' });
   const both = await Promise.all([sendLimitEarnedOnce(race.deps), sendLimitEarnedOnce(race.deps)]);
   assertEquals(both.map((o) => o.sent).sort(), [null, 'whatsapp'].sort());
   assertEquals(race.calls.filter((c) => c === 'whatsapp').length, 1);
   assertEquals(race.calls.filter((c) => c === 'messenger').length, 1);
});

Deno.test('raise waiting: already claimed, or no such claim: nothing is sent', async () => {
   for (const over of [{ claimed: true }, { missing: true }]) {
      const w = world(over);
      const out = await sendLimitEarnedOnce(w.deps);
      assertEquals(out.sent, null);
      assertEquals(out.reason, over.claimed ? 'already_claimed' : 'not_found');
      assertEquals(w.calls, ['reserve']);
   }
});

Deno.test('raise waiting: not delivered the first time, a later call can still tell them (once)', async () => {
   const w = world({ messenger: 'outside', whatsapp: 'none' });
   assertEquals((await sendLimitEarnedOnce(w.deps)).reason, 'not_delivered');
   // Later they write to the Page: the window is open now.
   const later = { ...w.deps, sendMessenger: () => Promise.resolve({ ok: true }) };
   assertEquals((await sendLimitEarnedOnce(later)).sent, 'messenger');
   assertEquals((await sendLimitEarnedOnce(later)).reason, 'already_told');
});

Deno.test('raise waiting: our reading of the window decides the order, and it is still ONE message', async () => {
   // Open: Messenger first, WhatsApp untouched.
   const open = world({ window: 'open' });
   assertEquals((await sendLimitEarnedOnce(open.deps)).sent, 'messenger');
   assertEquals(open.calls, ['reserve', 'window open', 'messenger']);
   // Closed: WhatsApp carries it and Messenger is not tried at all.
   const closed = world({ window: 'closed' });
   const out = await sendLimitEarnedOnce(closed.deps);
   assertEquals(out, { sent: 'whatsapp', messenger: 'not tried (outside 24h)', whatsapp: 'sent' });
   assertEquals(closed.calls, ['reserve', 'window closed', 'whatsapp']);
   // Open by our reading but the send is refused: WhatsApp.
   const wrongOpen = world({ window: 'open', messenger: 'outside' });
   assertEquals((await sendLimitEarnedOnce(wrongOpen.deps)).sent, 'whatsapp');
   assertEquals(wrongOpen.calls, ['reserve', 'window open', 'messenger', 'whatsapp']);
});

Deno.test('raise waiting: window read as closed and no WhatsApp: Messenger gets one last try before giving up', async () => {
   // Our reading was wrong (it has been before): the message still arrives, once.
   const lucky = world({ window: 'closed', whatsapp: 'none' });
   assertEquals(await sendLimitEarnedOnce(lucky.deps), { sent: 'messenger', messenger: 'sent', whatsapp: 'no WhatsApp' });
   assertEquals(lucky.calls, ['reserve', 'window closed', 'messenger']);
   // Really closed: nothing delivered, the row is given back.
   const none = world({ window: 'closed', whatsapp: 'fails', messenger: 'outside' });
   const out = await sendLimitEarnedOnce(none.deps);
   assertEquals(out.sent, null);
   assertEquals(out.reason, 'not_delivered');
   assertEquals(none.calls, ['reserve', 'window closed', 'whatsapp', 'messenger', 'release']);
   assertEquals(none.row.told, false);
});

Deno.test('a won spin that waits to be claimed: "your spin is ready" also opens the dashboard', async () => {
   const { spinReadyMessengerText, spinReadyWhatsAppLine } = await import('./limitUpMessage.ts');
   for (const lang of ['en', 'fil'] as const) {
      assertStringIncludes(spinReadyMessengerText('Maria', lang), 'https://moodeng.app/dashboard');
      assertStringIncludes(cleanTemplateParam(spinReadyWhatsAppLine(lang)), 'moodeng.app/dashboard');
   }
});


// Fix round 2026-11-30 (gate closed = staging): a raise that is NOT a claim reads exactly as on staging —
// the waited filter and the moodeng_limit_up template outside the 24-hour window. Since 2026-12-22 (owner) the template
// is held for a spin they have not watched and for a raise that waits for Claim (limitUpNote).
Deno.test('admin-messenger limit_up (not a claim): staging behaviour — waited filter + template fallback', async () => {
   const src = await Deno.readTextFile(new URL('../admin-messenger/index.ts', import.meta.url));
   const start = src.indexOf("if (Number(user.cs) !== to) return json({ ok: false, reason: 'limit_changed' });");
   const end = src.indexOf("if (body.action === 'send')", start);
   if (start < 0 || end < 0) throw new Error('limit_up non-claim branch not found');
   const branch = src.slice(start, end);
   if (!/\.from\('limit_boost_spins'\)[\s\S]*?\.eq\('waited', true\)/.test(branch)) throw new Error('waited filter missing');
   if (/to_limit/.test(branch)) throw new Error('non-claim branch must not match spins by to_limit (staging does not)');
   if (!/psid && note\.amountTemplate/.test(branch)) throw new Error('the amount template must be held for an unwatched spin or an unclaimed raise');
   if (!/\.is\('seen_at', null\)[\s\S]*?\.from\('limit_claims'\)[\s\S]*?\.is\('claimed_at', null\)/.test(branch)) throw new Error('unwatched spin / unclaimed raise not read');
   if (!/sendUtilityTemplate\(svc, psid, \{ name: 'moodeng_limit_up'/.test(branch)) throw new Error('moodeng_limit_up fallback missing');
   // and the claim branch (before it) still has its own wording
   const claim = src.slice(src.indexOf('if (body.claim === true) {'), start);
   if (!/limitEarnedMessengerText/.test(claim) || !/sendLimitEarnedOnce/.test(claim)) throw new Error('claim branch changed');
});

// The raise waits for proof (raise_needs_proof): the message says what to send, never "Tap to claim".
Deno.test('raise waits for proof: reading the server', () => {
   assertEquals(proofNeedOf({ state: 'ok', parts: null }), null);
   assertEquals(proofNeedOf(null), null);
   assertEquals(proofNeedOf('send'), null);
   assertEquals(proofNeedOf({ state: 'send', parts: null }), { missing: [] });
   assertEquals(proofNeedOf({ state: 'send', parts: { income: false, history: false, bill: false, income_kind: 'payslip' } }), {
      missing: ['payslip', 'history', 'bill']
   });
   assertEquals(proofNeedOf({ state: 'checking', parts: { income: true, history: false, bill: true, income_kind: 'earnings' } }), {
      missing: ['history']
   });
   assertEquals(proofNeedOf({ state: 'send', parts: { income: false, history: true, bill: true, income_kind: 'earnings' } }), {
      missing: ['earnings']
   });
});

Deno.test('raise waits for proof: the words name what is missing', () => {
   assertEquals(proofAskLine({ missing: ['payslip', 'history', 'bill'] }, 'en'), 'Send your payslip, GCash history (1 month) and electric bill to get it');
   assertEquals(proofAskLine({ missing: ['history', 'bill'] }, 'en'), 'Send your GCash history (1 month) and electric bill to get it');
   assertEquals(proofAskLine({ missing: ['bill'] }, 'en'), 'Send your electric bill to get it');
   assertEquals(proofAskLine({ missing: [] }, 'en'), 'Send your income proof to get it');
   assertEquals(
      limitEarnedProofMessengerText('Maria', 'en', { missing: ['history', 'bill'] }, 'repay'),
      '🎁 Thank you for paying, Maria! A credit limit increase is waiting for you. Send your GCash history (1 month) and electric bill to get it: https://moodeng.app/dashboard'
   );
   for (const lang of ['en', 'fil'] as const)
      for (const source of [undefined, 'repay', 'streak', 'step']) {
         const m = limitEarnedProofMessengerText('Maria', lang, { missing: ['payslip', 'history'] }, source);
         const w = limitEarnedProofWhatsAppLine(lang, { missing: ['payslip', 'history'] }, source);
         assertEquals(/tap|claim/i.test(m) || /tap|claim/i.test(w), false);
         assertEquals(m.includes('payslip') && w.includes('payslip') && w.includes('moodeng.app/dashboard'), true);
         assertEquals(w.includes('$'), false);
         assertEquals(cleanTemplateParam(w), w);
      }
});

// George, 2026-12-17: nobody learns how much the raise is from a message. They see it in the app.
Deno.test('raise waiting: no message says how much, whatever the source, language or missing proof', () => {
   const needs = [{ missing: [] }, { missing: ['bill'] }, { missing: ['payslip', 'history', 'bill'] }] as ProofNeed[];
   for (const lang of ['en', 'fil'] as const)
      for (const source of [undefined, 'repay', 'streak', 'step', 'spin', 'game', 'sure'])
         for (const text of [
            limitEarnedMessengerText('Maria', lang, source),
            limitEarnedWhatsAppLine(lang, source),
            ...needs.flatMap((need) => [
               limitEarnedProofMessengerText('Maria', lang, need, source),
               limitEarnedProofWhatsAppLine(lang, need, source)
            ])
         ]) {
            assertEquals(/[$₱+]|USDC|undefined/.test(text), false, text);
            assertStringIncludes(text, 'credit limit');
         }
});
