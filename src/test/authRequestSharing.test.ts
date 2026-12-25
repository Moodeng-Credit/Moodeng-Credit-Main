import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The app used to ask the auth server and read the signed-in profile once per caller, so a page load
// made the same two requests several times over. These pin the sharing rules: one request for callers
// asking at the same moment, never an answer from before the caller asked, never across accounts.
type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
const defer = <T>(): Deferred<T> => {
   let resolve: (value: T) => void = () => undefined;
   const promise = new Promise<T>((r) => (resolve = r));
   return { promise, resolve };
};

type GetUserResult = { data: { user: { id: string; user_metadata: Record<string, unknown> } | null }; error: null | { message: string } };
type ProfileResult = { data: Record<string, unknown> | null; error: null | { message: string } };

const h = vi.hoisted(() => ({
   session: null as null | { access_token: string; user: { id: string; user_metadata: Record<string, unknown> } },
   getUser: vi.fn(),
   profileRead: vi.fn(),
   signOut: vi.fn(async () => ({ error: null })),
   refreshSession: vi.fn(async () => ({ error: null }))
}));

vi.mock('@/lib/recordSessionIp', () => ({ recordSessionIp: vi.fn() }));
vi.mock('@/lib/push/webPushClient', () => ({ detachPushSubscriptionForSignOut: vi.fn() }));
vi.mock('@/lib/authRedirect', () => ({ getAuthRedirectUrl: () => 'https://example.test/auth/confirm' }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      auth: {
         getSession: async () => ({ data: { session: h.session }, error: null }),
         getUser: h.getUser,
         signOut: h.signOut,
         refreshSession: h.refreshSession
      },
      functions: { invoke: async () => ({ data: null, error: null }) },
      from: () => {
         const builder = {
            select: () => builder,
            eq: () => builder,
            maybeSingle: () => h.profileRead()
         };
         return builder;
      }
   })
}));

const { convertedGuestNeedsPassword, dropServerAuthAnswerOn, fetchUser, readServerAuthUser, resetAuthRequestSharing, verifyAuthUser } =
   await import('@/store/slices/authSlice');

const run = () => fetchUser()((() => undefined) as never, (() => ({})) as never, undefined as never).unwrap();

const authUser = (id: string) => ({ id, user_metadata: {} });
const sessionFor = (id: string, token = `token-${id}`) => ({ access_token: token, user: authUser(id) });
const profileRow = (id: string, extra: Record<string, unknown> = {}) => ({
   id,
   username: `user-${id}`,
   email: `${id}@example.test`,
   display_name: 'Test Person',
   created_at: '2026-01-01T00:00:00.000Z',
   updated_at: '2026-01-01T00:00:00.000Z',
   ...extra
});
const settle = async () => {
   for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('shared auth check and profile read', () => {
   beforeEach(() => {
      resetAuthRequestSharing();
      h.getUser.mockReset();
      h.profileRead.mockReset();
      h.session = sessionFor('u-1');
      h.getUser.mockImplementation(async (): Promise<GetUserResult> => ({ data: { user: authUser('u-1') }, error: null }));
      h.profileRead.mockImplementation(async (): Promise<ProfileResult> => ({ data: profileRow('u-1'), error: null }));
   });

   it('makes one auth check and one profile read for callers asking at the same moment', async () => {
      const results = await Promise.all([run(), run(), run(), run()]);
      expect(h.getUser).toHaveBeenCalledTimes(1);
      expect(h.profileRead).toHaveBeenCalledTimes(1);
      for (const user of results) expect(user.id).toBe('u-1');
   });

   it('shares the boot auth check with the profile fetch that follows it', async () => {
      const gate = defer<GetUserResult>();
      h.getUser.mockImplementation(() => gate.promise);
      const boot = verifyAuthUser(undefined, h.session);
      const screen = run();
      await settle();
      gate.resolve({ data: { user: authUser('u-1') }, error: null });
      expect((await boot).user?.id).toBe('u-1');
      await screen;
      await run();
      expect(h.getUser).toHaveBeenCalledTimes(1);
   });

   it('gives a caller who asks after the read was sent a fresh read, not the earlier answer', async () => {
      const first = defer<ProfileResult>();
      h.profileRead.mockImplementationOnce(() => first.promise);
      const early = run();
      await settle();
      expect(h.profileRead).toHaveBeenCalledTimes(1);

      // A save lands, and the screen that saved asks for the profile while the first read is in the air.
      h.profileRead.mockImplementationOnce(async () => ({ data: profileRow('u-1', { username: 'after-save' }), error: null }));
      const late = run();
      first.resolve({ data: profileRow('u-1', { username: 'before-save' }), error: null });

      expect((await late).username).toBe('after-save');
      expect((await early).username).toBe('before-save');
      expect(h.profileRead).toHaveBeenCalledTimes(2);
   });

   it('reads again on the next call once a read has finished', async () => {
      await run();
      await run();
      expect(h.profileRead).toHaveBeenCalledTimes(2);
      // The auth server was checked moments ago: the second call uses the session it already has.
      expect(h.getUser).toHaveBeenCalledTimes(1);
   });

   it('never hands a new sign-in the answer asked for by the session before it', async () => {
      const oldCheck = defer<GetUserResult>();
      h.getUser.mockImplementationOnce(() => oldCheck.promise);
      const before = run();
      await settle();

      // Another account signs in on this tab while the first check is still in the air.
      h.session = sessionFor('u-2');
      h.getUser.mockImplementationOnce(async () => ({ data: { user: authUser('u-2') }, error: null }));
      h.profileRead.mockImplementation(async () => ({ data: profileRow('u-2'), error: null }));
      const after = await run();
      expect(after.id).toBe('u-2');
      expect(h.getUser).toHaveBeenCalledTimes(2);

      oldCheck.resolve({ data: { user: null }, error: { message: 'session not found' } });
      await expect(before).rejects.toBeTruthy();
   });

   it('does not keep a failed auth check: the next call asks the server again', async () => {
      h.getUser.mockImplementationOnce(async () => ({ data: { user: null }, error: { message: 'network down' } }));
      await expect(run()).rejects.toBeTruthy();
      const user = await run();
      expect(user.id).toBe('u-1');
      expect(h.getUser).toHaveBeenCalledTimes(2);
   });

   it('reports a failed check to everyone who shared it, so the boot refresh fallback still runs', async () => {
      h.getUser.mockImplementation(async () => ({ data: { user: null }, error: { message: 'expired' } }));
      const [a, b] = await Promise.all([verifyAuthUser(undefined, h.session), verifyAuthUser(undefined, h.session)]);
      expect(a.error).toBeTruthy();
      expect(b.error).toBeTruthy();
      expect(h.getUser).toHaveBeenCalledTimes(1);
   });

   it('shares nothing once signed out, and fails like before', async () => {
      h.session = null;
      h.getUser.mockImplementation(async () => ({ data: { user: null }, error: null }));
      await expect(Promise.all([run(), run()])).rejects.toBeTruthy();
      expect(h.getUser).toHaveBeenCalledTimes(2);
      expect(h.profileRead).not.toHaveBeenCalled();
   });

   it('after a token refresh: no new server check for the same person, and a fresh profile read', async () => {
      await run();
      h.session = sessionFor('u-1', 'token-after-refresh');
      h.profileRead.mockImplementation(async () => ({ data: profileRow('u-1', { username: 'fresh' }), error: null }));
      expect((await run()).username).toBe('fresh');
      // Checked moments ago: the session in the browser is enough.
      expect(h.getUser).toHaveBeenCalledTimes(1);
      expect(h.profileRead).toHaveBeenCalledTimes(2);
   });

   it('a caller on a refreshed token does not join a load still waiting on the old token', async () => {
      const oldCheck = defer<GetUserResult>();
      h.getUser.mockImplementationOnce(() => oldCheck.promise);
      const onOldToken = run();
      await settle();

      h.session = sessionFor('u-1', 'token-after-refresh');
      const onNewToken = await run();
      expect(onNewToken.id).toBe('u-1');
      expect(h.getUser).toHaveBeenCalledTimes(2);
      expect(h.profileRead).toHaveBeenCalledTimes(1);

      oldCheck.resolve({ data: { user: authUser('u-1') }, error: null });
      await onOldToken;
      expect(h.profileRead).toHaveBeenCalledTimes(2);
   });

   it('asks the server again when a different person is signed in', async () => {
      await run();
      h.session = sessionFor('u-2');
      h.getUser.mockImplementation(async () => ({ data: { user: authUser('u-2') }, error: null }));
      h.profileRead.mockImplementation(async () => ({ data: profileRow('u-2'), error: null }));
      expect((await run()).id).toBe('u-2');
      expect(h.getUser).toHaveBeenCalledTimes(2);
   });
});

// The password gate, the email cards and the Facebook card each asked the auth server who is signed in, on every
// page open. They now use one answer, up to a minute old. It is always the server's, and it never outlives a change.
describe("the server's answer, kept for a minute", () => {
   const answers = (user: Record<string, unknown>) =>
      h.getUser.mockImplementation(async () => ({ data: { user: { id: 'u-1', user_metadata: {}, ...user } }, error: null }));
   const emailNow = async (options?: { maxAgeMs?: number }) => (await readServerAuthUser(options)).user?.email;

   beforeEach(() => {
      resetAuthRequestSharing();
      h.getUser.mockReset();
      h.session = sessionFor('u-1');
      answers({ email: 'first@example.test' });
   });
   afterEach(() => vi.restoreAllMocks());

   it('one question for the start of the app and every card after it', async () => {
      await verifyAuthUser(undefined, h.session);
      expect(await emailNow()).toBe('first@example.test');
      expect(await convertedGuestNeedsPassword()).toBe(false);
      await Promise.all([emailNow(), emailNow()]);
      expect(h.getUser).toHaveBeenCalledTimes(1);
   });

   it('is the copy of the server, not the one saved in this browser', async () => {
      h.session = { access_token: 'token-u-1', user: { ...authUser('u-1'), email: 'old-saved-copy@example.test' } as never };
      await emailNow();
      expect(await emailNow()).toBe('first@example.test');
   });

   it('is asked again after a minute, and at once when the caller needs it fresh', async () => {
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      await emailNow();
      answers({ email: 'second@example.test' });
      clock.mockReturnValue(now + 59_000);
      expect(await emailNow()).toBe('first@example.test');
      expect(await emailNow({ maxAgeMs: 0 })).toBe('second@example.test');
      answers({ email: 'third@example.test' });
      clock.mockReturnValue(now + 59_000 + 60_000);
      expect(await emailNow()).toBe('third@example.test');
   });

   it.each([
      ['signed out', 'SIGNED_OUT', null],
      ['account details changed', 'USER_UPDATED', { user: { id: 'u-1' } }],
      ['another account signed in', 'SIGNED_IN', { user: { id: 'u-2' } }]
   ])('is dropped when: %s', async (_label, event, session) => {
      await emailNow();
      dropServerAuthAnswerOn(event, session);
      answers({ email: 'second@example.test' });
      expect(await emailNow()).toBe('second@example.test');
   });

   it('stays when the same account is announced again (every return to the tab)', async () => {
      await emailNow();
      dropServerAuthAnswerOn('SIGNED_IN', { user: { id: 'u-1' } });
      await emailNow();
      expect(h.getUser).toHaveBeenCalledTimes(1);
   });

   it('is never used for another session, even without an event', async () => {
      await emailNow();
      h.session = sessionFor('u-2');
      h.getUser.mockImplementation(async () => ({ data: { user: { ...authUser('u-2'), email: 'other@example.test' } }, error: null }));
      expect(await emailNow()).toBe('other@example.test');
      h.session = null;
      h.getUser.mockImplementation(async () => ({ data: { user: null }, error: { message: 'no session' } }));
      expect((await readServerAuthUser()).user).toBeNull();
   });

   it('a question sent before a change is not joined or remembered after it', async () => {
      const before = defer<unknown>();
      h.getUser.mockImplementationOnce(() => before.promise);
      const early = emailNow();
      await settle();
      dropServerAuthAnswerOn('USER_UPDATED', { user: { id: 'u-1' } });
      answers({ email: 'changed@example.test' });
      expect(await emailNow({ maxAgeMs: 0 })).toBe('changed@example.test');
      before.resolve({ data: { user: { ...authUser('u-1'), email: 'first@example.test' } }, error: null });
      expect(await early).toBe('first@example.test');
      expect(await emailNow()).toBe('changed@example.test');
      expect(h.getUser).toHaveBeenCalledTimes(2);
   });

   it('a failed answer is not kept', async () => {
      h.getUser.mockImplementationOnce(async () => ({ data: { user: null }, error: { message: 'network down' } }));
      expect((await readServerAuthUser()).user).toBeNull();
      expect(await emailNow()).toBe('first@example.test');
   });

   it.each([
      ['a guest', { is_anonymous: true, user_metadata: { guest_email: 'guest@example.test', passwordless: true } }],
      ['a new email not confirmed yet', { email: 'first@example.test', new_email: 'second@example.test' }],
      ['a former guest without a password', { user_metadata: { guest_email: 'guest@example.test', passwordless: true } }]
   ])('is never kept for %s: they often finish in another browser', async (_label, user) => {
      answers(user);
      await readServerAuthUser();
      await readServerAuthUser();
      expect(h.getUser).toHaveBeenCalledTimes(2);
   });

   it('a guest who confirms their email in another browser is still asked for a password here', async () => {
      answers({ is_anonymous: true, user_metadata: { guest_email: 'guest@example.test', passwordless: true } });
      await verifyAuthUser(undefined, h.session);
      answers({ email: 'guest@example.test', user_metadata: { guest_email: 'guest@example.test', passwordless: true } });
      expect(await convertedGuestNeedsPassword()).toBe(true);
   });
});
