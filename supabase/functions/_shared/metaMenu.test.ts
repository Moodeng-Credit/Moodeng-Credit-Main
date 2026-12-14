import { assertEquals } from 'jsr:@std/assert@1';

import { languageMessage, menuActionFor, menuMessage, menuPayload, messengerProfileBody, metaPostbacks, type OwnMenuDeps, ownMenuMode, runOwnMenu } from './metaMenu.ts';

const PAGE = '1148756028310286';
const PSID = '36467993596124868';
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

Deno.test('the menu and language messages carry buttons our own router understands, within Meta limits', () => {
   // deno-lint-ignore no-explicit-any
   const buttons = (m: any) => m.message.attachment.payload.buttons as Array<{ title: string; payload: string }>;
   for (const locale of ['en', 'fil'] as const) {
      const menu = menuMessage(PSID, locale, { name: 'Ana' });
      assertEquals(buttons(menu).map((b) => menuActionFor(b)), ['verify', 'borrow', 'language']);
      assertEquals(buttons(menu).every((b) => b.title.length <= 20), true);
      assertEquals(buttons(languageMessage(PSID, locale)).map((b) => menuActionFor(b)), ['lang_en', 'lang_fil']);
   }
   // deno-lint-ignore no-explicit-any
   assertEquals((menuMessage(PSID, 'en', { name: 'Ana' }) as any).message.attachment.payload.text.startsWith('Hi Ana!'), true);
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
