import { describe, expect, it } from 'vitest';

import { canPick, cardView, chipView, doneView, earnRows, entryFrom, refusalSay, rewardSay, shelfCards, stallSay } from '@/views/pandesal/bakeryModel';
import { boardView, feedView, hubParts, jarDays, jarView, playDaysLine, playLine, sureView } from '@/views/pandesal/hubModel';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import type { BakeryState, HubState } from '@/views/pandesal/types';

let keyN = 0;
const key = () => `00000000-0000-4000-8000-${String(++keyN).padStart(12, '0')}`;

// Every state the bakery and the hub can show, worked out from server-shaped answers (the mock's, which pass
// through the real readers). Sample numbers only.

const shelf = async (...p: string[]) => (await createMockPandesalApi(makeWorld(...p)).bakery()) as BakeryState;
const hub = async (...p: string[]) => (await createMockPandesalApi(makeWorld(...p)).hub()) as HubState;

describe('bakery: the +$1 card on the shelf', () => {
   const limit = async (...p: string[]) => shelfCards(await shelf(...p), 'en').find((c) => c.id === 'limit')!;
   it('affordable, month has room: price, "This month: $2 of $3", pips, ONE purple "Trade"', async () => {
      const v = await limit('base');
      expect(v).toMatchObject({ state: 'ok', name: '+$1 on your limit', price: 30, monthLine: 'This month: $2 of $3', pips: { filled: 2, total: 3 }, dim: false });
      expect(v).toMatchObject({ tradable: true, status: null, gap: null });
   });
   it('short: the gap in plain words + a bar, the reach line only when close, no button', async () => {
      const poor = await limit('poor');
      expect(poor).toMatchObject({ state: 'short', tradable: false, status: null, reachLine: '3 more on-time payments', dim: false });
      expect(poor.gap).toEqual({ line: 'You have 6 · need 24 more', have: 6, price: 30 });
      const s = await shelf('poor');
      expect(cardView({ ...s, hint: 5 }, s.items[0], 'en').reachLine).toBeNull();
      expect(cardView({ ...s, hint: 2 }, s.items[0], 'en').reachLine).toBe('2 more on-time payments');
      expect(cardView({ ...s, hint: 1 }, s.items[0], 'en').reachLine).toBe('1 more on-time payment');
   });
   it('month full (decision a): when it comes back, no button, nothing to save', async () => {
      const v = await limit('monthfull');
      expect(v).toMatchObject({ state: 'blocked', status: "You've grown enough this month. Back on Dec 24", tradable: false });
      expect(JSON.stringify(v)).not.toMatch(/save/i);
      expect((await limit('monthfull', 'old_server')).status).toBe("You've grown enough this month. Back next month");
   });
   it('at the top: no price, the plain line, no button', async () => {
      expect(await limit('cap')).toMatchObject({ state: 'blocked', price: null, status: "You're at your highest limit", tradable: false });
   });
   it('needs a repayment / not now: plain words', async () => {
      expect(await limit('locked')).toMatchObject({ state: 'blocked', status: 'Opens after an on-time payment', tradable: false });
      const s = await shelf('base');
      s.items[0] = { ...s.items[0], available: false, reason: 'not_now', why: null };
      expect(cardView(s, s.items[0], 'en')).toMatchObject({ state: 'blocked', status: 'Not right now', tradable: false });
   });
   it('Filipino', async () => {
      expect(shelfCards(await shelf('base'), 'fil')[0]).toMatchObject({ name: '+$1 sa limit mo', monthLine: 'Ngayong buwan: $2 sa $3' });
   });
   it('no month rule: no strip, no pips', async () => {
      const s = { ...(await shelf('base')), month: null };
      expect(cardView(s, s.items[0], 'en')).toMatchObject({ monthLine: null, pips: null });
   });
});

describe('bakery: the shelf, picking, refusals', () => {
   it('three featured cards in order: +$1, −$1 fee, lucky try; the fee and the lucky try say what they do', async () => {
      const cards = shelfCards(await shelf('base'), 'en');
      expect(cards.map((c) => [c.id, c.name, c.price, c.tradable])).toEqual([
         ['limit', '+$1 on your limit', 30, true],
         ['fee', '−$1 on your next fee', 25, true],
         ['lucky', 'One lucky try', 10, true]
      ]);
      expect(cards[1].explain).toBe("Pay $1 less on your next loan's fee.");
      expect(cards[2].explain).toBe("Today's lucky try at +$1, without playing a game.");
   });
   it('short items show the gap; unavailable ones say why and have no button', async () => {
      const s = await shelf('poor', 'tried');
      // (no Moo-Spin: retired for borrowers, spec 6s - never on the shelf, whatever the server sends)
      const cards = shelfCards(s, 'en');
      expect(cards.find((c) => c.id === 'lucky')).toMatchObject({ state: 'blocked', status: "You've had today's lucky try. Back tomorrow", tradable: false });
      expect(cards.find((c) => c.id === 'fee')).toMatchObject({ state: 'short', gap: { line: 'You have 6 · need 19 more', have: 6, price: 25 }, tradable: false });
   });
   it('the Moo-Spin ticket is never shown (retired, spec 6s), offered or not', async () => {
      expect(shelfCards(await shelf('base'), 'en').map((v) => v.id)).toEqual(['limit', 'fee', 'lucky']);
      expect(shelfCards(await shelf('spin_off'), 'en').map((v) => v.id)).toEqual(['limit', 'fee', 'lucky']);
   });
   it('"How to bake more": the real amounts from the server; games and feeding only while on; no "games give luck"', async () => {
      expect(earnRows(await shelf('base'), 'en')).toEqual([
         { key: 'on_time', label: 'Pay on time', amount: 10, to: null },
         { key: 'streak_3', label: '3 in a row', amount: 15, to: null },
         { key: 'streak_5', label: '5 in a row', amount: 25, to: null },
         { key: 'streak_10', label: '10 in a row', amount: 50, to: null },
         { key: 'games', label: 'Fiesta games: up to 10 a day', amount: null, to: '/play' },
         { key: 'feed', label: 'Feed Moodeng 7 days in a row', amount: 20, to: '/while-you-wait' }
      ]);
      expect(earnRows(await shelf('owner'), 'en').map((r) => r.key)).toEqual(['on_time', 'streak_3', 'streak_5', 'streak_10', 'games']);
      expect(earnRows(await shelf('base', 'old_server'), 'en').map((r) => r.key)).toEqual(['on_time', 'streak_3', 'streak_5', 'streak_10']);
      expect(JSON.stringify(earnRows(await shelf('base'), 'en'))).not.toMatch(/luck/i);
   });
   it('item amounts come from the shelf', async () => {
      const s = await shelf('base');
      s.items[0] = { ...s.items[0], gives: 2 };
      expect(cardView(s, s.items[0], 'en')).toMatchObject({ name: '+$2 on your limit', art: '+$2' });
   });
   it('canPick mirrors the shelf; the bubble is kind', async () => {
      expect(canPick(await shelf('base'), 'limit')).toEqual({ ok: true });
      expect(canPick(await shelf('poor'), 'spin')).toEqual({ ok: false, reason: 'short', need: 9 });
      expect(refusalSay('en', 'short', 9)).toBe('9 more to go. Pay on time to bake more.');
      expect(refusalSay('en', 'month_full', null)).toBe("You've grown enough this month. Back next month");
      expect(refusalSay('en', 'overdue', null)).toBe('Repay your loan first.');
      expect(refusalSay('en', 'too_fast', null)).toBe('That did not work. Tap again.');
   });
   it('the stall greets a poor basket differently', async () => {
      expect(stallSay(await shelf('base'), 'en', null)).toBe('Welcome! Trade your Pandesal here.');
      expect(stallSay(await shelf('poor'), 'en', null)).toBe("Keep baking. You're getting there!");
   });
});

describe('bakery: after a trade (one tap; the limit sign steps up)', () => {
   it('+$1: from → to on the sign, "$16 of $25"', async () => {
      const before = await shelf('base');
      const res = await createMockPandesalApi(makeWorld('base')).trade('limit', key());
      if (!res.ok) throw new Error('trade refused');
      expect(doneView(res, before, 'en')).toEqual({ kind: 'limit', say: 'Yay! Your limit went up.', from: 15, to: 16, of: '$16 of $25', top: 25 });
   });
   it('lucky try: a miss shows the bar; a win to claim has ONE button "Claim +$1"', async () => {
      const before = await shelf('base');
      const miss = await createMockPandesalApi(makeWorld('base')).trade('lucky', key());
      if (!miss.ok) throw new Error('refused');
      expect(doneView(miss, before, 'en')).toEqual({ kind: 'lucky_miss', say: 'Not this time. It filled one on your bar.', bar: { have: 4, need: 5 } });
      const w = makeWorld('base');
      w.luckyWins = true;
      const win = await createMockPandesalApi(w).trade('lucky', key());
      if (!win.ok) throw new Error('refused');
      expect(doneView(win, before, 'en')).toMatchObject({ kind: 'lucky_claim', button: 'Claim +$1', amount: 1 });
   });
   it('spin and fee', async () => {
      const before = await shelf('rich');
      const api = createMockPandesalApi(makeWorld('rich'));
      const spin = await api.trade('spin', key());
      const fee = await api.trade('fee', key());
      if (!spin.ok || !fee.ok) throw new Error('refused');
      expect(doneView(spin, before, 'en')).toEqual({ kind: 'spin', say: 'One Moo-Spin is yours.' });
      expect(doneView(fee, before, 'en')).toEqual({ kind: 'fee', say: '$1 off your next fee.', art: '−$1' });
   });
});

describe('rewards and the dashboard chip', () => {
   it('reward bubbles from the server kind', () => {
      expect(rewardSay({ id: '1', kind: 'streak_3', amount: 15 }, 'en')).toBe('3 on-time payments in a row!');
      expect(rewardSay({ id: '1', kind: 'streak_5', amount: 15 }, 'fil')).toBe('5 sunod-sunod na on-time na bayad!');
      expect(rewardSay({ id: '1', kind: 'first_on_time', amount: 5 }, 'en')).toBe('Your first on-time payment!');
      expect(rewardSay({ id: '1', kind: 'other', amount: 5 }, 'en')).toBe('A reward for you!');
   });
   it('chip: "42 · Trade" with "+$1 ready", or "Claim" when a reward waits; hidden when off or unread', async () => {
      const api = createMockPandesalApi(makeWorld('base'));
      expect(chipView(entryFrom(await api.summary(), await api.bakery()), 'en')).toEqual({
         label: '42 to spend · Trade',
         aria: 'Pandesal to spend: 42. Open the bakery',
         badge: '+$1 ready',
         badgeKind: 'ready'
      });
      const rw = createMockPandesalApi(makeWorld('reward'));
      expect(chipView(entryFrom(await rw.summary(), await rw.bakery()), 'en')).toMatchObject({ badge: 'Claim', badgeKind: 'claim' });
      const poor = createMockPandesalApi(makeWorld('poor'));
      expect(chipView(entryFrom(await poor.summary(), await poor.bakery()), 'en')).toMatchObject({ badge: null });
      const off = createMockPandesalApi(makeWorld('off'));
      expect(chipView(entryFrom(await off.summary(), null), 'en')).toBeNull();
      expect(chipView(entryFrom(null, null), 'en')).toBeNull();
   });
});

describe('hub: feeding Moodeng', () => {
   it('new: hungry, today pulses, no best line', async () => {
      const v = feedView((await hub('new')).feed!, 'en');
      expect(v).toMatchObject({ streak: 0, fed: false, missed: false, pose: 'hungry', line: 'She is hungry. Give her a pandesal.', best: null, button: { label: 'Feed Moodeng', disabled: false } });
      expect(v.feet[6]).toEqual({ label: 'Today', on: false, now: true });
   });
   it('mid-week: "Day 5 is waiting", 3 more days to the reward', async () => {
      const v = feedView((await hub('base')).feed!, 'en');
      expect(v.line).toBe('Day 5 is waiting. Feed her today.');
      expect(v.milestoneLine).toBe('3 more days = 20 Pandesal');
      expect(feedView({ ...(await hub('base')).feed!, milestoneAmount: null }, 'en').milestoneLine).toBe('3 more days to a Pandesal reward');
   });
   it('fed today: "Yum!", the button is "Fed today" and disabled (once a day)', async () => {
      const v = feedView((await hub('fed')).feed!, 'en');
      expect(v).toMatchObject({ fed: true, pose: 'eat', line: 'Yum! Day 5. Come back tomorrow.', button: { label: 'Fed today', disabled: true } });
   });
   it('missed a day: the kind state with her best', async () => {
      const v = feedView((await hub('broken_streak')).feed!, 'en');
      expect(v).toMatchObject({ missed: true, pose: 'sleep', line: 'She missed you. Start again today.', best: 'Your best so far: 6 days in a row.' });
   });
   it('one day to go', async () => {
      expect(feedView((await hub('seven')).feed!, 'en').milestoneLine).toBe('1 more day = 20 Pandesal');
   });
});

describe('hub: the "+$1 for sure" bar', () => {
   it('filling: "5 tries and you get +$1 for sure", "3 of 5", the month line', async () => {
      const h = await hub('base');
      expect(sureView(h.sure!, h.limitClaims.total, 'en')).toMatchObject({
         mode: 'filling',
         title: '5 tries and you get +$1 for sure',
         have: 3,
         need: 5,
         tileLine: '3 of 5',
         monthLine: 'This month: $2 of $3',
         button: { kind: 'ok' },
         justFilled: null
      });
   });
   it('where the notches came from, oldest first', async () => {
      const h = await hub('base');
      expect(sureView(h.sure!, 0, 'en').sources).toEqual(['A spin that missed', 'A lucky try that missed', 'A spin that missed']);
   });
   it('server states: saved for next month / kept at the top, with what is saved', async () => {
      const m = await hub('sure_saved');
      expect(sureView(m.sure!, 0, 'en')).toMatchObject({ mode: 'saved', tileLine: 'Saved for next month', savedLine: '+$1 saved for next month', button: { kind: 'ok' } });
      const t = await hub('sure_top');
      expect(sureView(t.sure!, 0, 'en')).toMatchObject({ mode: 'kept', title: '5 tries and +$1 is saved for you', tileLine: 'You are at the top for now', savedLine: '+$1 kept safe for you' });
   });
   it('the play target from the server', () => {
      expect(playLine('en', 3)).toBe('Play 3 days this week for better luck');
      expect(playDaysLine('en', 2, 3)).toBe('2 of 3 days');
      expect(playDaysLine('fil', 4, 3)).toBe('3 sa 3 araw');
      expect(playLine('en', null)).toBe('Play on more days this week for better luck');
   });
   it('just filled by a missed spin: says so', async () => {
      const h = await hub('sure_four');
      expect(sureView(h.sure!, 0, 'en', true).justFilled).toBe('Your spin filled one.');
   });
   it('full: "+$1 is yours" and ONE button "Claim +$1"', async () => {
      const h = await hub('sure_ready');
      expect(sureView(h.sure!, h.limitClaims.total, 'en')).toMatchObject({ mode: 'ready', have: 5, tileLine: '+$1 is yours', button: { kind: 'claim', label: 'Claim +$1' } });
   });
   it('another raise waiting (a spin win, not the sure +$1): the bar stays as it is', async () => {
      const api = createMockPandesalApi(makeWorld('other_raise'));
      const h = (await api.hub())!;
      const c = (await api.limitClaims())!;
      expect(c).toEqual({ total: 2, sureWaiting: false });
      expect(h.sure?.state).toBe('filling');
      expect(sureView(h.sure!, h.limitClaims.total, 'en')).toMatchObject({ mode: 'filling', have: 3, tileLine: '3 of 5' });
      const r = createMockPandesalApi(makeWorld('sure_ready'));
      expect(await r.limitClaims()).toEqual({ total: 1, sureWaiting: true });
   });
   it('not unlocked: "Repay a loan on time to unlock it"', async () => {
      const h = await hub('locked');
      expect(sureView(h.sure!, 0, 'en')).toMatchObject({ mode: 'locked', tileLine: 'Repay a loan on time to unlock it' });
      expect(sureView(h.sure!, 0, 'fil').tileLine).toBe('Magbayad ng loan on time para ma-unlock ito');
   });
   it('no tries yet', async () => {
      const h = await hub('new');
      expect(sureView(h.sure!, 0, 'en').howLine).toBe('No tries yet. Your first one will show here.');
   });
});

describe('hub: repay jar, board, parts', () => {
   const peso = (usd: number) => `₱${Math.round(usd * 58.5)}`;
   it('no day yet: pick first, the button is off', async () => {
      const j = jarView((await hub('new')).jar!, 'en', peso);
      expect(j).toMatchObject({ picked: false, tileBig: 'Pick your day', button: { kind: 'none', label: 'Pick a day first', disabled: true } });
      expect(j.days.map((d) => d.label)).toEqual(['Dec 16', 'Dec 23', 'Dec 30']);
      expect(j.days[2].due).toBe(true);
   });
   it('planned: what to set aside this week (the server total over the server weeks, in pesos)', async () => {
      const j = jarView((await hub('base')).jar!, 'en', peso);
      expect(j).toMatchObject({ picked: true, full: false, thisWeek: '₱161', aside: '2 more weeks to go', button: { kind: 'tick', label: 'I set money aside', disabled: false } });
   });
   it('full: ready to repay on the planned day', async () => {
      const j = jarView((await hub('jar_full')).jar!, 'en', peso);
      expect(j).toMatchObject({ full: true, tileBig: 'Ready to repay', aside: 'Your jar is full. Repay on Dec 23.', button: { kind: 'ok' } });
   });
   it('jar days stay inside first..due', async () => {
      const days = jarDays({ loanId: 'l', firstDay: '2026-12-26', dueDay: '2026-12-30', total: 5, plannedDay: null, weeks: 1, ticks: 0, tickedThisWeek: false, full: false });
      expect(days).toEqual([{ day: '2026-12-30', due: true }]);
   });
   it('streak board: only their own rank and days; no names of others anywhere', async () => {
      const b = boardView(await hub('base'), 'en');
      expect(b).toEqual({ rank: 12, title: "You're #12 this week", daysLine: '4 days' });
      expect(boardView(await hub('new'), 'en')).toEqual({ rank: null, title: 'Feed Moodeng today to join the board.', daysLine: null });
   });
   it('parts follow the switches', async () => {
      expect(hubParts(await hub('base'))).toEqual({ feed: true, sure: true, jar: true, lesson: true, play: true, board: true, bakery: true });
      expect(hubParts(await hub('off'))).toBeNull();
      const h = await hub('base');
      expect(hubParts({ ...h, on: { ...h.on, bakery: false } })?.bakery).toBe(false);
      expect(hubParts({ ...h, sure: null, jar: null })).toMatchObject({ sure: false, jar: false });
   });
});
