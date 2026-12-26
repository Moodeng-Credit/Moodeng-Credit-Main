import { assertEquals } from 'jsr:@std/assert@1';

import { languageContent, menuActionFor, menuContent, menuPayload, messengerProfileBody, metaPostbacks, metaTaps, type OwnMenuDeps, ownMenuMode, quickReplyAction, runOwnMenu } from './metaMenu.ts';

const PAGE = '1148756028310286';
const PSID = '36409497456289244';
const post = (postback: Record<string, unknown>, lane: 'messaging' | 'standby' = 'messaging', sender = PSID) => ({
   object: 'page',
   entry: [{ id: PAGE, [lane]: [{ sender: { id: sender }, recipient: { id: PAGE }, timestamp: 1765700000000, postback }] }]
});

Deno.test('the menu switch is off unless it says test or on', () => {
   assertEquals([ownMenuMode(null), ownMenuMode('"on"'), ownMenuMode(' Test '), ownMenuMode('full')], ['off', 'on', 'test', 'off']);
});

Deno.test('our own payload names the button; an unknown one of ours is nothing', () => {
   assertEquals(menuActionFor({ payload: menuPayload('verify'), title: 'anything' }), 'verify');
   assertEquals(menuActionFor({ payload: 'MDNG_MENU:delete_everything', title: 'How to borrow' }), null);
});

Deno.test("a button SendPulse registered is understood by its title (its payload is SendPulse's own id, or stripped)", () => {
   assertEquals(menuActionFor({ payload: '6714e0f2a1b2c3', title: '✅ How do I verify?' }), 'verify');
   assertEquals(menuActionFor({ title: '📝 How to borrow' }), 'borrow');
   assertEquals(menuActionFor({ title: '🌐 Language' }), 'language');
   assertEquals(menuActionFor({ title: 'Filipino' }), 'lang_fil');
   assertEquals(menuActionFor({ title: 'English' }), 'lang_en');
   assertEquals(menuActionFor({ title: 'Get Started' }), 'get_started');
   assertEquals(menuActionFor({ title: 'Book a call' }), null);
   assertEquals(menuActionFor({}), null);
});

Deno.test('taps are read from both lanes; echoes of the Page, other Pages and plain messages are not taps', () => {
   const [tap] = metaPostbacks(post({ title: 'Get Started', payload: menuPayload('get_started') }, 'standby'));
   assertEquals([tap.lane, tap.psid, tap.title, tap.id], ['standby', PSID, 'Get Started', `pb_${PSID}_1765700000000`]);
   assertEquals(metaPostbacks(post({ title: 'x', mid: 'm_abcdefgh12345' }))[0].id, 'm_abcdefgh12345');
   assertEquals(metaPostbacks(post({ title: 'x' }, 'messaging', PAGE)).length, 0);
   assertEquals(metaPostbacks({ object: 'page', entry: [{ id: '999', messaging: [{ sender: { id: PSID }, postback: { title: 'x' } }] }] }).length, 0);
   assertEquals(metaPostbacks({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: PSID }, message: { mid: 'm_1', text: 'menu' } }] }] }).length, 0);
});

Deno.test('what we register: Get Started and the one ☰ entry the Page has today, both understood by our router', () => {
   const profile = messengerProfileBody();
   assertEquals(menuActionFor(profile.get_started), 'get_started');
   assertEquals(profile.persistent_menu.map((m) => [m.locale, m.call_to_actions.map((b) => `${b.title}=${menuActionFor(b)}`)]), [['default', ['📋 Menu / Help=menu']]]);
});

Deno.test("what SendPulse registered (read from the Page 2026-12-14) is understood: its Get Started payload and its ☰ entry's title", () => {
   assertEquals(menuActionFor({ payload: 'get_started', title: 'Get Started' }), 'get_started');
   assertEquals(menuActionFor({ payload: 'eyJjaGFpbiI6ImZjZDAxNzAx', title: '📋 Menu / Help' }), 'menu');
   assertEquals(menuActionFor({ title: '📋 Menu / Help' }), 'menu');
});

Deno.test('the menu and language messages are text with quick replies that our router understands, within Meta limits', () => {
   for (const locale of ['en', 'fil'] as const) {
      const menu = menuContent(locale, { name: 'Ana' });
      assertEquals(menu.quickReplies.map(quickReplyAction), ['verify', 'borrow', 'language']);
      assertEquals(menu.quickReplies.every((t) => t.length <= 20), true);
      assertEquals(languageContent(locale).quickReplies.map(quickReplyAction), ['lang_en', 'lang_fil']);
   }
   assertEquals(menuContent('en', { name: 'Ana' }).text.startsWith('Hi Ana!'), true);
});

Deno.test("only an exact title of ours is a menu tap: other bots' quick replies and ordinary words are not", () => {
   assertEquals(['1 All good', 'How do I verify my email?', 'english please', 'borrow', '', null].map((t) => quickReplyAction(t)), [null, null, null, null, null, null]);
});

const deps = (over: Partial<OwnMenuDeps>, answered: string[]): OwnMenuDeps => ({
   mode: () => Promise.resolve('on'),
   signature: () => Promise.resolve('ok'),
   route: () => Promise.resolve({ contactId: 'sp-contact', isTest: false }),
   claim: () => Promise.resolve(true),
   answer: (action, _tap, route) => {
      answered.push(`${action}:${route.contactId}`);
      return Promise.resolve();
   },
   ...over
});

Deno.test('off: a tap is left alone', async () => {
   const answered: string[] = [];
   await runOwnMenu(post({ title: '📝 How to borrow' }), deps({ mode: () => Promise.resolve('off') }, answered));
   assertEquals(answered, []);
});

Deno.test('on: a signed tap is answered under the id the person is known by', async () => {
   const answered: string[] = [];
   const outcome = await runOwnMenu(post({ title: '📝 How to borrow' }), deps({}, answered));
   assertEquals([answered, outcome.answered], [['borrow:sp-contact'], 1]);
});

Deno.test('a tap is never acted on without the app secret, or with a wrong signature', async () => {
   const answered: string[] = [];
   await runOwnMenu(post({ payload: menuPayload('verify') }), deps({ signature: () => Promise.resolve('none') }, answered));
   await runOwnMenu(post({ payload: menuPayload('verify') }), deps({ signature: () => Promise.resolve('bad') }, answered));
   assertEquals(answered, []);
});

Deno.test('test: only a person whose accounts are all test accounts', async () => {
   const answered: string[] = [];
   const mode = () => Promise.resolve('test' as const);
   await runOwnMenu(post({ payload: menuPayload('menu') }), deps({ mode }, answered));
   await runOwnMenu(post({ payload: menuPayload('menu') }), deps({ mode, route: () => Promise.resolve({ contactId: 'c', isTest: true }) }, answered));
   assertEquals(answered, ['menu:c']);
});

Deno.test("Meta's retry of the same tap is answered once; an unknown button is noted, not answered", async () => {
   const answered: string[] = [];
   let first = true;
   const claim = () => Promise.resolve(first ? !(first = false) : false);
   await runOwnMenu(post({ payload: menuPayload('verify') }), deps({ claim }, answered));
   await runOwnMenu(post({ payload: menuPayload('verify') }), deps({ claim }, answered));
   const outcome = await runOwnMenu(post({ title: 'Book a call' }), deps({}, answered));
   assertEquals([answered, outcome.notes[0].includes('unknown button')], [['verify:sp-contact'], true]);
});

Deno.test('one failing answer does not stop the others', async () => {
   const answered: string[] = [];
   const body = { object: 'page', entry: [{ id: PAGE, messaging: [1, 2].map((n) => ({ sender: { id: PSID }, timestamp: 1765700000000 + n, postback: { payload: menuPayload(n === 1 ? 'verify' : 'borrow') } })) }] };
   const outcome = await runOwnMenu(
      body,
      deps({ answer: (action) => (action === 'verify' ? Promise.reject(new Error('send failed')) : (answered.push(action), Promise.resolve())) }, answered)
   );
   assertEquals([answered, outcome.answered, outcome.notes.length], [['borrow'], 1, 2]);
});

Deno.test('Get Started from our confirm link gets no welcome (the answer about the code is the reply); any other Get Started does', async () => {
   const answered: string[] = [];
   const tap = { title: 'Get Started', payload: menuPayload('get_started') };
   for (const ref of ['MDNG-0A1B2C', '3598d58c-7ade-4b7c-9f12-7ed39350fe41__mdng_code=MDNG-0A1B2C']) await runOwnMenu(post({ ...tap, referral: { ref } }), deps({}, answered));
   assertEquals(answered, []);
   await runOwnMenu(post({ ...tap, referral: { ref: 'landing-page' } }), deps({}, answered));
   await runOwnMenu(post(tap), deps({}, answered));
   assertEquals(answered, ['get_started:sp-contact', 'get_started:sp-contact']);
});

// ---- "they were here" without writing (our own last-seen record once SendPulse no longer keeps it) ----
Deno.test('taps and link opens count as being here, newest per person; a message or an echo does not', () => {
   const at = 1765700000000;
   const body = {
      object: 'page',
      entry: [
         {
            id: PAGE,
            messaging: [
               { sender: { id: PSID }, recipient: { id: PAGE }, timestamp: at, postback: { title: 'Get Started', payload: menuPayload('get_started') } },
               { sender: { id: PSID }, recipient: { id: PAGE }, timestamp: at + 5000, postback: { title: 'A card button we do not know' } },
               { sender: { id: '22222222222222222' }, recipient: { id: PAGE }, timestamp: at + 1000, referral: { ref: 'MDNG-0A1B2C', source: 'SHORTLINK', type: 'OPEN_THREAD' } },
               { sender: { id: '33333333333333333' }, recipient: { id: PAGE }, timestamp: at, message: { mid: 'm_1', text: 'hello' } },
               { sender: { id: PAGE }, recipient: { id: '44444444444444444' }, timestamp: at, message: { is_echo: true, mid: 'm_2', text: 'hi' } }
            ]
         }
      ]
   };
   assertEquals(metaTaps(body, at + 60_000), [
      { psid: PSID, at: at + 5000, hasCode: false },
      { psid: '22222222222222222', at: at + 1000, hasCode: true }
   ]);
   // Get Started that carried our link's code: one tap, and it has a code (the link handler confirms it).
   const started = post({ title: 'Get Started', payload: 'x', referral: { ref: 'MDNG-0A1B2C' } });
   assertEquals(metaTaps(started, at + 60_000), [{ psid: PSID, at, hasCode: true }]);
   assertEquals(metaTaps({ object: 'page', entry: [{ id: '999', messaging: [{ sender: { id: PSID }, postback: { title: 'x' } }] }] }), []);
});
