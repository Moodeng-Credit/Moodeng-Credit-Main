import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

Deno.env.set('TELEGRAM_BOT_TOKEN', Deno.env.get('TELEGRAM_BOT_TOKEN') ?? 'test');
const { dayText, missingLine, runUnfinishedSignup, unfinishedText } = await import('./unfinishedSignup.ts');
type Item = import('./unfinishedSignup.ts').UnfinishedItem;
type Senders = import('./unfinishedSignup.ts').Senders;

const item = (o: Partial<Item> = {}): Item => ({
   pre_screening_id: 'ps1',
   user_id: 'u1',
   username: 'maria',
   name: 'Maria Test',
   step: 1,
   psid: 'psid1',
   locale: 'en',
   email: 'maria@example.com',
   quiet_minutes: 25,
   missing: { blocker: 'questions_left', history: true, app: 'maya', from: '2026-11-27', wrong_file: true },
   ...o
});

const world = (items: Item[], o: { on?: boolean; messenger?: boolean; push?: number; team?: boolean; taken?: boolean } = {}) => {
   const log: string[] = [];
   const svc = {
      rpc: () => Promise.resolve({ data: { on: o.on ?? true, items }, error: null }),
      from: () => ({
         insert: () => {
            log.push('claim');
            return Promise.resolve({ error: o.taken ? { message: 'duplicate key' } : null });
         },
         update: (v: { ways: string[] }) => {
            log.push(`ways:${v.ways.join('+')}`);
            return { eq: () => ({ eq: () => Promise.resolve({ error: null }) }) };
         }
      })
   };
   const out = {
      messenger: () => (log.push('messenger'), Promise.resolve({ ok: o.messenger ?? true })),
      push: () => (log.push('push'), Promise.resolve({ sent: o.push ?? 0 })),
      email: () => (log.push('email'), Promise.resolve()),
      teamStepIn: () => Promise.resolve(o.team ?? false),
      telegram: (_c: unknown, text: string) => (log.push(`team:${text}`), Promise.resolve()),
      adminChat: () => Promise.resolve('1')
   } as unknown as Senders;
   return { svc, out, log };
};

Deno.test('the missing history is named: the app, the first day, and why the file did not count', () => {
   const { title, body } = unfinishedText(item());
   assertEquals(title, 'Your sign-up is not finished yet 📎');
   assert(body.startsWith('Hi Maria! '));
   assert(body.includes('Your Maya history from Nov 27 to today.'));
   assert(body.includes('different paper'));
   assert(!/approv/i.test(body));
   assert(unfinishedText(item({ locale: 'fil' })).body.includes('Maya history mo mula Nov 27'));
});

Deno.test('no app or day known: still a plain ask', () => {
   assert(missingLine({ history: true }, 'en').startsWith('Your GCash, Maya or bank history for the last 30 days.'));
   assert(missingLine({ history: true, app: 'other' }, 'en').startsWith('Your GCash, Maya or bank history'));
   assertEquals(dayText('soon'), null);
   assertEquals(missingLine({ blocker: 'questions_left' }, 'en'), 'The last questions in the app.');
   assertEquals(missingLine({ blocker: 'videos_left' }, 'en'), 'Your short video.');
});

Deno.test('sends once, saves the ways, tells the team; email only when nothing else took it', async () => {
   const a = world([item()]);
   assertEquals((await runUnfinishedSignup(a.svc, {}, a.out)).sent, 1);
   assertEquals(a.log.slice(0, 4), ['claim', 'messenger', 'push', 'ways:Messenger']);
   assert(a.log[4].includes('@maria'));
   const b = world([item()], { messenger: false });
   await runUnfinishedSignup(b.svc, {}, b.out);
   assert(b.log.includes('ways:email'));
});

Deno.test('nothing goes out: dry look, switch off, team in the chat, already claimed', async () => {
   const dry = world([item()], { on: false });
   const res = await runUnfinishedSignup(dry.svc, { dry: true }, dry.out);
   assertEquals(res.would?.length, 1);
   assertEquals(dry.log, []);
   for (const o of [{ on: false }, { team: true }]) {
      const w = world([item()], o);
      await runUnfinishedSignup(w.svc, {}, w.out);
      assertEquals(w.log, []);
   }
   const taken = world([item()], { taken: true });
   await runUnfinishedSignup(taken.svc, {}, taken.out);
   assertEquals(taken.log, ['claim']);
});
