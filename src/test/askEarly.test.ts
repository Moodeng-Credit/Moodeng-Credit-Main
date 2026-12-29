import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';

// index.html asks the first questions of /repay, /dashboard and the admin while the app file is still downloading, and the app
// takes those answers (src/lib/supabase/earlyAnswers.ts). Pinned here with the real script, the real Supabase client and
// the app's own reads: the questions are word for word the app's, and an early answer is never used when it should not be.
// Everyone here is made up.
vi.mock('@/lib/recordSessionIp', () => ({ recordSessionIp: vi.fn() }));
vi.mock('@/lib/push/webPushClient', () => ({ detachPushSubscriptionForSignOut: vi.fn() }));

const URL_BASE = 'https://madeupproject.supabase.co';
const KEY = 'made-up-publishable-key';
const ME = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'made-up.token.one';

type Asked = { method: string; url: string; body: unknown; headers: Headers };
const asked: Asked[] = [];
let row: Record<string, unknown>;
let team: Array<Record<string, unknown>>;
let respond: (ask: Asked) => Promise<Response>;

const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const isEarly = (ask: Asked) => ask.headers.get('x-client-info') === 'moodeng-early';
const name = (ask: Asked) => `${ask.method} ${ask.url.replace(URL_BASE, '')}`;
const loan = {
   id: 'loan-1',
   borrower_user_id: ME,
   loan_status: 'Lent',
   repayment_status: 'Unpaid',
   loan_amount: 45,
   total_repayment_amount: 49.5
};

const answer = async (ask: Asked): Promise<Response> => {
   if (ask.url.includes('/auth/v1/user'))
      return json({ id: ME, aud: 'authenticated', email: 'test@example.test', user_metadata: {}, app_metadata: {} });
   if (ask.url.includes('/rest/v1/users')) return json([row]);
   if (ask.url.includes('/rest/v1/admin_users')) return json(team);
   if (ask.url.includes('/rest/v1/loans')) return json([loan]);
   if (ask.url.endsWith('/admin_stuck_saved')) return json({ age_s: 60, people: [{ user_id: ME }] });
   if (ask.url.endsWith('/my_pre_kyc_gate')) return json(true);
   if (ask.url.endsWith('/get_wallet_last')) return json(false);
   if (ask.url.endsWith('/my_loan_fee_discounts')) return json([]);
   return json({});
};

const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const script = /<script id="ask-early">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
const openPage = (path: string, { url = URL_BASE, key = KEY } = {}) => {
   window.history.pushState({}, '', path);
   new Function(script.replace('%VITE_SUPABASE_URL%', url).replace('%VITE_SUPABASE_PUBLISHABLE_KEY%', key))();
};

const load = async () => {
   vi.resetModules();
   const [client, early, auth, loans, overdue, gate, wallet, idTrack] = await Promise.all([
      import('@/lib/supabase/client'),
      import('@/lib/supabase/earlyAnswers'),
      import('@/store/slices/authSlice'),
      import('@/store/slices/loanSlice'),
      import('@/hooks/useDefaultedBorrowerSupport'),
      import('@/hooks/usePreKycGate'),
      import('@/hooks/useWalletLast'),
      import('@/hooks/useIdOnboarding')
   ]);
   return { client, early, auth, loans, overdue, gate, wallet, idTrack };
};
type App = Awaited<ReturnType<typeof load>>;

/** Signed in the way @supabase/ssr itself keeps it (its own storage writes the cookies). */
const signIn = async (app: App, { token = TOKEN, expiresIn = 3600, about = 'Niña 🦛 ' } = {}) => {
   const auth = app.client.getSupabaseBrowserClient().auth as unknown as {
      storageKey: string;
      storage: { setItem: (key: string, value: string) => Promise<void> };
   };
   const session = {
      access_token: token,
      refresh_token: 'made-up-refresh',
      token_type: 'bearer',
      expires_in: expiresIn,
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
      user: { id: ME, aud: 'authenticated', email: 'test@example.test', app_metadata: {}, user_metadata: { about: about.repeat(400) } }
   };
   await auth.storage.setItem(auth.storageKey, JSON.stringify(session));
};

const run = <T>(thunk: unknown): Promise<T> =>
   (thunk as (d: unknown, g: unknown, x: unknown) => { unwrap: () => Promise<T> })(
      () => undefined,
      () => ({}),
      undefined
   ).unwrap();
const readProfile = (app: App) => run<{ id?: string } | null>(app.auth.fetchUser());
const readLoans = (app: App) => run<unknown[]>(app.loans.getUserLoans({ userId: ME }));

const start = async (app: App) => {
   const profile = await readProfile(app);
   const [loans, overdue] = await Promise.all([
      readLoans(app),
      app.overdue.fetchDefaultedBorrowerSupport(ME),
      app.idTrack.fetchIdOnboarding(),
      app.wallet.fetchWalletLast()
   ]);
   const next = await Promise.all([app.gate.fetchPreKycGate(), app.gate.fetchJourneyV2(), app.gate.fetchPrescreenPath()]);
   return { profile, loans, overdue, next };
};

const clearCookies = () => {
   for (const pair of document.cookie.split('; ')) document.cookie = `${pair.split('=')[0]}=; Max-Age=0; path=/`;
};

let app: App;
beforeEach(async () => {
   vi.stubEnv('VITE_SUPABASE_URL', URL_BASE);
   vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', KEY);
   window.localStorage.clear();
   clearCookies();
   delete window.__moodengEarly;
   document.head.innerHTML = '';
   asked.length = 0;
   row = {
      id: ME,
      username: 'testborrower',
      email: 'test@example.test',
      user_role: 'borrower',
      loan_access_status: 'pending',
      is_didit: null
   };
   team = [{ id: 'team-1', user_id: ME, role: 'admin', active: true, display_name: 'Testa' }];
   respond = answer;
   vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL, init?: RequestInit) => {
         const ask = { method: init?.method ?? 'GET', url: String(input), body: init?.body, headers: new Headers(init?.headers) };
         asked.push(ask);
         return respond(ask);
      })
   );
   app = await load();
   await signIn(app);
});
afterEach(() => {
   vi.useRealTimers();
   vi.unstubAllGlobals();
   vi.unstubAllEnvs();
   delete window.__moodengEarly;
   window.history.pushState({}, '', '/');
});

const settle = () => new Promise((done) => setTimeout(done, 0));

describe('the early questions', () => {
   it('are word for word what the app asks: address, body and header names', async () => {
      await start(app);
      const own = new Map(asked.map((ask) => [name(ask), ask]));
      asked.length = 0;

      openPage('/repay');
      await settle();
      expect(asked.length).toBe(10);
      for (const ask of asked) {
         const same = own.get(name(ask));
         expect(same, `the app never asks ${name(ask)}`).toBeDefined();
         expect(ask.body).toEqual(same?.body);
         expect([...ask.headers.keys()].sort()).toEqual([...(same?.headers.keys() ?? [])].sort());
         expect(ask.headers.get('authorization')).toBe(same?.headers.get('authorization'));
      }
   });

   it.each(['/repay', '/repay/', '/dashboard'])('answer the app on %s: the same result, and nothing asked twice', async (path) => {
      const before = await start(app);
      asked.length = 0;
      app = await load();

      openPage(path);
      await settle();
      const early = asked.length;
      const after = await start(app);
      expect(after).toEqual(before);
      expect(after.loans).toHaveLength(1);
      expect(asked.slice(early)).toEqual([]);
   });

   it('leave out the next-step questions for someone already approved or verified', async () => {
      row = { ...row, loan_access_status: 'approved' };
      openPage('/dashboard');
      await settle();
      expect(asked.map(name).filter((ask) => /pre_kyc|journey|prescreen/.test(ask))).toEqual([]);
      expect(asked).toHaveLength(7);
   });

   it('are not asked on other pages, signed out, near the end of a session, without settings, or when switched off', async () => {
      openPage('/request-board');
      openPage('/dashboard/milestones');
      openPage('/administrator');
      openPage('/repay', { url: '%VITE_SUPABASE_URL%' });
      openPage('/repay', { url: 'encrypted:abc' });
      await signIn(app, { expiresIn: 60 });
      openPage('/repay');
      await signIn(app);
      app.early.rememberAskEarlyOff({ ask_early_off: true });
      openPage('/repay');
      app.early.rememberAskEarlyOff({ ask_early_off: false });
      clearCookies();
      openPage('/repay');
      await settle();
      expect(asked).toEqual([]);
      expect(window.__moodengEarly).toBeUndefined();
   });
});

describe('the early questions of the admin', () => {
   const startAdmin = async (a: App) => {
      const { getCurrentAdmin } = await import('@/app/admin/adminSupabase');
      // As the app does it: the sign-in check, the profile, then the admin's own check (AuthInitializer, ProtectedRoute, page.tsx).
      await a.auth.verifyAuthUser();
      const profile = await readProfile(a);
      return { profile, admin: await getCurrentAdmin(profile?.id) };
   };

   it.each(['/admin', '/admin/', '/admin/home', `/admin/user/${ME}`])(
      'are the app’s own on %s: the same result, and nothing asked twice',
      async (path) => {
         const before = await startAdmin(app);
         expect(before.admin?.display_name).toBe('Testa');
         const own = new Map(asked.map((ask) => [name(ask), ask]));
         asked.length = 0;
         app = await load();

         openPage(path);
         await settle();
         expect(asked).toHaveLength(3);
         for (const ask of asked) {
            const same = own.get(name(ask));
            expect(same, `the admin never asks ${name(ask)}`).toBeDefined();
            expect([...ask.headers.keys()].sort()).toEqual([...(same?.headers.keys() ?? [])].sort());
         }
         expect(await startAdmin(app)).toEqual(before);
         expect(asked).toHaveLength(3);
      }
   );

   it('Stuck people: also the last answer the database kept, word for word as the page asks it, and not asked twice', async () => {
      const { loadStuckAll } = await import('@/app/admin/stuck/stuckApi');
      const look = () =>
         new Promise<number>((done) => {
            void loadStuckAll(false, { onScreen: () => [], onPart: (part) => part.savedAt && done(part.facts.length) }).catch(
               () => undefined
            );
         });
      const last = () => asked.filter((ask) => name(ask).endsWith('/admin_stuck_saved'));
      openPage('/admin/stuck');
      await settle();
      expect(asked).toHaveLength(4);
      const [early] = last();
      await startAdmin(app);
      // What the rest of the admin asks at the same moment drops the other early answers, not this one.
      await app.client.getSupabaseBrowserClient().rpc('admin_directory_bundle' as never);
      expect(Object.keys(window.__moodengEarly?.asks ?? {})).toHaveLength(1);
      expect(await look()).toBe(1);
      expect(last()).toEqual([early]);
      // Without the early one the page asks the same thing itself.
      delete window.__moodengEarly;
      const { forgetStuckPeople } = await import('@/app/admin/stuck/stuckApi');
      forgetStuckPeople();
      expect(await look()).toBe(1);
      const own = last()[1];
      expect([own.method, own.url, own.body]).toEqual([early.method, early.url, early.body]);
      expect([...own.headers.keys()].sort()).toEqual([...early.headers.keys()].sort());
   });

   it('give nobody else a way in: not on the team = not an admin', async () => {
      team = [];
      openPage('/admin/home');
      await settle();
      expect((await startAdmin(app)).admin).toBeNull();
      expect(asked).toHaveLength(3);
   });
});

describe('the early picture', () => {
   const early = () =>
      [...document.head.querySelectorAll<HTMLLinkElement>('link[rel=preload]')]
         .filter((link) => link.as === 'image')
         .map((link) => link.getAttribute('href'));
   const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

   it('is the one the page shows first, asked for once (another address would download two)', () => {
      openPage('/repay');
      expect(early()).toEqual(['/repay-story/scene-amount.webp']);
      expect(source('src/views/repay/Repay.tsx')).toContain("scene: '/repay-story/scene-amount.webp'");
      document.head.innerHTML = '';
      openPage('/dashboard/');
      expect(early()).toEqual([DASHBOARD_V2_ASSETS.heroBackground]);
   });

   it('also comes for a session the app must renew first, without any early question', async () => {
      await signIn(app, { expiresIn: -60 });
      openPage('/repay');
      await settle();
      expect(early()).toEqual(['/repay-story/scene-amount.webp']);
      expect(asked).toEqual([]);
   });

   it('is not asked for on other pages, signed out, or when switched off', async () => {
      openPage('/request-board');
      openPage('/dashboard/milestones');
      openPage('/admin/stuck');
      app.early.rememberAskEarlyOff({ ask_early_off: true });
      openPage('/repay');
      app.early.rememberAskEarlyOff({ ask_early_off: false });
      clearCookies();
      openPage('/repay');
      openPage('/dashboard');
      expect(early()).toEqual([]);
   });
});

describe('the early connection to the database', () => {
   const connect = /<script id="connect-early">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
   it.each([
      [URL_BASE, [URL_BASE]],
      ['encrypted:abc', []],
      ['%VITE_SUPABASE_URL%', []]
   ])('with the address %s', (url, expected) => {
      new Function(connect.replace('%VITE_SUPABASE_URL%', url))();
      const links = [...document.head.querySelectorAll('link[rel=preconnect][crossorigin]')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual(expected);
      expect(asked).toEqual([]);
   });
});

describe('the app asks for itself', () => {
   const openAndCount = async () => {
      openPage('/repay');
      await settle();
      asked.length = 0;
   };
   const appAsked = () => asked.filter((ask) => !isEarly(ask)).map(name);

   it('for a refresh: an early answer is used once, then the loans are read again', async () => {
      await openAndCount();
      await readLoans(app);
      expect(appAsked()).toEqual([]);
      await readLoans(app);
      expect(appAsked().filter((ask) => ask.includes('/loans'))).toHaveLength(1);
   });

   it.each([
      [
         'a function that changes something',
         (a: App) => a.client.getSupabaseBrowserClient().functions.invoke('made-up-repay', { body: {} })
      ],
      ['a database call that changes something', (a: App) => a.client.getSupabaseBrowserClient().rpc('claim_made_up' as never)],
      ['the agency check, which can move a due date', (a: App) => a.client.getSupabaseBrowserClient().rpc('my_agency' as never)],
      [
         'a save',
         (a: App) =>
            a.client
               .getSupabaseBrowserClient()
               .from('users')
               .update({ username: 'new' } as never)
               .eq('id', ME)
      ]
   ])('after %s', async (_label, change) => {
      await openAndCount();
      await change(app);
      asked.length = 0;
      await readLoans(app);
      expect(appAsked().filter((ask) => ask.includes('/loans'))).toHaveLength(1);
   });

   it('but not after the small notes every start sends', async () => {
      await openAndCount();
      const client = app.client.getSupabaseBrowserClient();
      for (const fn of [
         'set_my_timezone',
         'record_signup_source',
         'sync_user_rewards',
         'card_switches',
         'my_pace',
         'get_my_rewards',
         'account_merge_offer',
         'reminder_answer_state',
         'register_push_subscription'
      ])
         await client.rpc(fn as never);
      await client.functions.invoke('record-session-ip', { body: {} });
      asked.length = 0;
      await readLoans(app);
      expect(appAsked()).toEqual([]);
   });

   it('when another session is signed in', async () => {
      await openAndCount();
      await signIn(app, { token: 'made-up.token.two' });
      await readLoans(app);
      const loans = asked.filter((ask) => name(ask).includes('/loans'));
      expect(loans).toHaveLength(1);
      expect(loans[0].headers.get('authorization')).toBe('Bearer made-up.token.two');
   });

   it.each([
      ['refused', async () => json({ message: 'no' }, 500)],
      ['lost', async () => Promise.reject(new TypeError('Failed to fetch'))]
   ])('when the early question was %s', async (_label, fail) => {
      respond = (ask) => (isEarly(ask) ? fail() : answer(ask));
      await openAndCount();
      expect(await readLoans(app)).toHaveLength(1);
      expect((await readProfile(app))?.id).toBe(ME);
      expect(appAsked().filter((ask) => ask.includes('/loans'))).toHaveLength(1);
   });

   it('when the early answers are too old: since the page opened, or since the app started', async () => {
      const { EARLY_FROM_OPEN_MS, EARLY_FROM_FIRST_ASK_MS } = app.early;
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now');
      try {
         clock.mockReturnValue(now);
         await openAndCount();
         clock.mockReturnValue(now + EARLY_FROM_OPEN_MS + 1);
         await readLoans(app);
         expect(appAsked().filter((ask) => ask.includes('/loans'))).toHaveLength(1);
         expect(window.__moodengEarly).toBeUndefined();

         clock.mockReturnValue(now);
         await openAndCount();
         await readProfile(app);
         clock.mockReturnValue(now + EARLY_FROM_FIRST_ASK_MS + 1);
         await readLoans(app);
         expect(appAsked().filter((ask) => ask.includes('/loans'))).toHaveLength(1);
      } finally {
         clock.mockRestore();
      }
   });

   it('when the early question hangs', async () => {
      respond = (ask) => (isEarly(ask) ? new Promise<Response>(() => undefined) : answer(ask));
      await openAndCount();
      vi.useFakeTimers({ toFake: ['setTimeout'] });
      const loans = readLoans(app);
      await vi.advanceTimersByTimeAsync(app.early.EARLY_WAIT_MS * 2 + 10);
      expect(await loans).toHaveLength(1);
      expect(appAsked().filter((ask) => ask.includes('/loans'))).toHaveLength(1);
   });
});
