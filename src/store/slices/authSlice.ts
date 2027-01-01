import { createAsyncThunk, createSlice, original } from '@reduxjs/toolkit';
import type { User as SupabaseAuthUser } from '@supabase/supabase-js';

import { clarityEvent } from '@/lib/analytics/clarity';
import { FIRST_TOUCH_STORAGE_KEY } from '@/lib/attribution';
import { AUTH_NEXT_STORAGE_KEY } from '@/lib/authNext';
import { getAuthRedirectUrl } from '@/lib/authRedirect';
import { clearClientAuthState } from '@/lib/authSessionCleanup';
import { PENDING_PAYMENTS_STORAGE_KEY } from '@/lib/basePayReconciliation';
import { PENDING_INVITE_STORAGE_KEY } from '@/lib/friendReferrals';
import { CODE_STEP_KEY } from '@/lib/inviteCodeStep';
import { clearLandingSessionCookie } from '@/lib/landingSessionCookie';
import { setLastUsedAuth } from '@/lib/lastUsedAuth';
import { LAST_USED_AUTH_STORAGE_KEY } from '@/lib/lastUsedAuth';
import { PENDING_SHARED_REQUEST_KEY } from '@/lib/pendingSharedRequest';
import {
   areSmsCodesOn,
   facebookPlaceholderEmail,
   generatePhoneUsername,
   guestPlaceholderEmail,
   hasGeneratedUsername,
   isSmsSignupEnabled,
   phonePlaceholderEmail,
   SIGNUP_NEEDS_EMAIL_MESSAGE,
   SMS_TEST_FLAG_KEY,
   usernameCandidatesFromName
} from '@/lib/phoneAuth';
import { TEAM_CODE_STORAGE_KEY } from '@/lib/preScreening';
import { detachPushSubscriptionForSignOut } from '@/lib/push/webPushClient';
import { recordSessionIp } from '@/lib/recordSessionIp';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/types';
import { clearAuthCookieClient } from '@/lib/utils/cookieConfig';
import { keepRecentEqual } from '@/store/keepRecentEqual';
import {
   type AccountStatus,
   type AuthState,
   type LivenessStatus,
   type LoanAccessStatus,
   type User,
   type UserRole,
   type WalletFaceStatus,
   type WalletProvider,
   WorldId
} from '@/types/authTypes';

type UpdateUserPayload = {
   username?: string;
   displayName?: string;
   avatarUrl?: string | null;
   avatarBackground?: string | null;
   email?: string | null;
   password?: string;
   telegramUsername?: string | null;
   walletAddress?: string | null;
   walletChainId?: number | null;
   walletConnectorName?: string | null;
   walletProvider?: WalletProvider | null;
};

const supabaseClient = () => getSupabaseBrowserClient();
type SupabaseClientType = ReturnType<typeof supabaseClient>;
type UserRow = Database['public']['Tables']['users']['Row'];
type UserInsert = Database['public']['Tables']['users']['Insert'];
type WorldIdStatus = Database['public']['Enums']['world_id_status'];
type TelegramAuthData = {
   id?: number | string;
   username?: string;
   allows_write_to_pm?: boolean | number | string;
};

const toOptionalString = (value: number | string | bigint | null | undefined): string | undefined => {
   if (value === null || value === undefined) return undefined;
   return value.toString();
};

const toOptionalNumber = (value: number | string | null | undefined): number | undefined => {
   if (value === null || value === undefined || value === '') return undefined;
   const numberValue = Number(value);
   return Number.isSafeInteger(numberValue) ? numberValue : undefined;
};

const allowsTelegramWrite = (value: TelegramAuthData['allows_write_to_pm']): boolean =>
   value === true || value === 1 || value === '1' || value === 'true';

const getTelegramProfileUpdates = (authData?: TelegramAuthData): Database['public']['Tables']['users']['Update'] => {
   const telegramId = toOptionalNumber(authData?.id);
   const updates: Database['public']['Tables']['users']['Update'] = {};

   if (telegramId !== undefined) {
      updates.telegram_id = telegramId;
      if (allowsTelegramWrite(authData?.allows_write_to_pm)) {
         updates.chat_id = telegramId;
      }
   }

   // Only a real Telegram login (it carries a Telegram id). Email, guest and phone sign-ups also put a
   // `username` in their metadata (the part before the @); copying that here made a fake, unique
   // Telegram username, so the next person with the same email start couldn't sign up at all
   // ("users_telegram_username_key", George 2026-10-18), and admin showed them as on Telegram.
   if (telegramId !== undefined && authData?.username) {
      updates.telegram_username = authData.username;
   }

   return updates;
};

const normalizeProfileText = (value: unknown): string | undefined => {
   if (typeof value !== 'string') return undefined;
   const trimmed = value.trim();
   return trimmed.length > 0 ? trimmed : undefined;
};

export const isObfuscatedExistingSignupUser = (user?: Pick<SupabaseAuthUser, 'identities'> | null): boolean =>
   Array.isArray(user?.identities) && user.identities.length === 0;

const EXISTING_ACCOUNT_MISMATCH_MESSAGE =
   'An account with this email already exists. Sign in instead, or reset your password if you need to regain access.';

/**
 * Handles a signup attempt against an email that already has an account.
 *
 * "Implicit login": if the password the user typed into the signup form is the
 * correct password for the existing account, we silently sign them in rather than
 * stranding them on an "account already exists" dead-end. If the password does not
 * match, we surface an actionable existing-account state (the signup form shows
 * Sign In / Reset Password links) — deliberately without firing a reset email, so
 * impatient users don't trip Supabase's reset rate limit.
 */
const resolveExistingAccount = async (supabase: SupabaseClientType, email: string, password: string) => {
   const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });

   if (!signInError) {
      const user = await fetchCurrentUserProfile();
      return {
         isExistingUser: true as const,
         loggedIn: true as const,
         username: user.username,
         user
      };
   }

   return {
      isExistingUser: true as const,
      reason: 'existing' as const,
      message: EXISTING_ACCOUNT_MISMATCH_MESSAGE
   };
};

const deriveUsername = (authUser: SupabaseAuthUser, explicit?: string): string => {
   if (explicit) {
      return explicit;
   }

   const metadataUsername = authUser.user_metadata?.username;
   if (typeof metadataUsername === 'string' && metadataUsername.trim().length > 0) {
      return metadataUsername;
   }

   if (authUser.email) {
      const [local] = authUser.email.split('@');
      return `${local}-${authUser.id.slice(0, 6)}`;
   }

   return `user-${authUser.id.slice(0, 6)}`;
};

const ensureUserProfileRow = async (
   supabase: SupabaseClientType,
   authUser: SupabaseAuthUser,
   overrides?: { username?: string; email?: string; isWorldId?: string | WorldIdStatus }
): Promise<UserRow> => {
   // Phone-only and guest accounts have no (confirmed) email; public.users.email is NOT NULL, so
   // they get a placeholder. A guest's typed email stays pending in Supabase Auth until confirmed.
   // Guest first: a phone guest has a (still unconfirmed) phone but is a guest all the same.
   // Facebook can sign someone in without an email (phone-registered Facebook): placeholder too.
   const providers = (authUser.app_metadata?.providers as string[] | undefined) ?? [authUser.app_metadata?.provider as string | undefined];
   const email =
      overrides?.email ??
      (authUser.email ||
         (authUser.is_anonymous
            ? guestPlaceholderEmail(authUser.id)
            : authUser.phone
              ? phonePlaceholderEmail(authUser.id)
              : providers.includes('facebook')
                ? facebookPlaceholderEmail(authUser.id)
                : undefined));

   if (!email) {
      throw new Error('Email is required to seed user profile');
   }

   // First, try to fetch existing profile
   const { data: existingProfile } = await supabase.from('users').select('*').eq('id', authUser.id).maybeSingle();

   // If profile exists, return it (don't update to avoid unique constraint violations)
   if (existingProfile) {
      return existingProfile;
   }

   // Profile doesn't exist, create new one
   const payload: UserInsert = {
      id: authUser.id,
      username: deriveUsername(authUser, overrides?.username),
      display_name: normalizeProfileText(authUser.user_metadata?.name) ?? null,
      email,
      // Verification is never taken from sign-up details (the user controls user_metadata); only the
      // server sets it (verify-worldid, Didit). The database resets it on insert anyway.
      is_world_id: WorldId.INACTIVE,
      ...getTelegramProfileUpdates(authUser.user_metadata as TelegramAuthData | undefined)
   };

   const { data, error } = await supabase.from('users').insert(payload).select('*').single();

   if (!error && data) {
      return data;
   }

   // 23505 = unique violation. Either the row was created concurrently (another tab / the auth
   // listener) or the chosen username is taken. Without a retry the user is left with no profile row.
   if (error?.code === '23505') {
      const { data: raced } = await supabase.from('users').select('*').eq('id', authUser.id).maybeSingle();
      if (raced) {
         return raced;
      }

      const base = payload.username.replace(new RegExp(`-${authUser.id.slice(0, 6)}$`), '');
      const { data: retried, error: retryError } = await supabase
         .from('users')
         .insert({ ...payload, username: `${base}-${authUser.id.slice(0, 6)}` })
         .select('*')
         .single();

      if (!retryError && retried) {
         return retried;
      }

      throw retryError ?? new Error('Failed to ensure user profile');
   }

   throw error ?? new Error('Failed to ensure user profile');
};

const mapSupabaseRowToUser = (row: UserRow, avatarUrl?: string, displayName?: string, avatarBackground?: string): User => ({
   id: row.id,
   username: row.username,
   email: row.email,
   avatarUrl,
   avatarBackground,
   displayName: displayName ?? row.display_name ?? undefined,
   facebookName: (row as UserRow & { facebook_name?: string | null }).facebook_name?.trim() || undefined,
   googleId: row.google_id ?? undefined,
   walletAddress: row.wallet_address ?? undefined,
   walletChainId: (row as UserRow & { wallet_chain_id?: number | null }).wallet_chain_id ?? undefined,
   walletConnectorName: (row as UserRow & { wallet_connector_name?: string | null }).wallet_connector_name ?? undefined,
   walletProvider: (row as UserRow & { wallet_provider?: WalletProvider | null }).wallet_provider ?? undefined,
   walletSuspended: (row as UserRow & { wallet_suspended?: boolean | null }).wallet_suspended === true,
   isWorldId: row.is_world_id,
   nullifierHash: row.nullifier_hash ?? undefined,
   isWorldIdPassport: (row as UserRow & { is_world_id_passport?: WorldIdStatus | null }).is_world_id_passport ?? undefined,
   passportNullifierHash: (row as UserRow & { nullifier_hash_passport?: string | null }).nullifier_hash_passport ?? undefined,
   isDidit: (row as UserRow & { is_didit?: WorldIdStatus | null }).is_didit ?? undefined,
   diditSubmittedAt: (row as UserRow & { didit_submitted_at?: string | null }).didit_submitted_at ?? undefined,
   diditIdStatus: (row as UserRow & { didit_id_status?: string | null }).didit_id_status ?? undefined,
   diditDeclineReason: (row as UserRow & { didit_decline_reason?: string | null }).didit_decline_reason ?? undefined,
   diditSessionUrl: (row as UserRow & { didit_session_url?: string | null }).didit_session_url ?? undefined,
   livenessStatus: (row as UserRow & { liveness_status?: LivenessStatus | null }).liveness_status ?? undefined,
   livenessSessionId: (row as UserRow & { liveness_session_id?: string | null }).liveness_session_id ?? undefined,
   walletFaceStatus: (row as UserRow & { wallet_face_status?: WalletFaceStatus | null }).wallet_face_status ?? undefined,
   walletFaceSessionId: (row as UserRow & { wallet_face_session_id?: string | null }).wallet_face_session_id ?? undefined,
   telegramUsername: row.telegram_username ?? undefined,
   telegramId: toOptionalString(row.telegram_id),
   chatId: toOptionalString(row.chat_id),
   mal: row.mal,
   nal: row.nal,
   cs: row.cs,
   accountStatus: (row as UserRow & { account_status?: AccountStatus | null }).account_status ?? 'active',
   userRole: row.user_role ?? undefined,
   loanAccessStatus: (row as UserRow & { loan_access_status?: LoanAccessStatus | null }).loan_access_status ?? undefined,
   loanAccessRetryAt: (row as UserRow & { loan_access_retry_at?: string | null }).loan_access_retry_at ?? undefined,
   loanAccessSeenAt: (row as UserRow & { loan_access_seen_at?: string | null }).loan_access_seen_at ?? undefined,
   missedLastCall: (row as UserRow & { video_call_outcome?: string | null }).video_call_outcome === 'no_show',
   attendedCall: (row as UserRow & { video_call_outcome?: string | null }).video_call_outcome === 'attended',
   hasReferral: Boolean(row.redeemed_referral_code_id),
   hasVerifiedContact: Boolean(
      (row as UserRow & { messenger_verified_at?: string | null }).messenger_verified_at ||
      (row as UserRow & { whatsapp_verified_at?: string | null }).whatsapp_verified_at
   ),
   // Both lines a loan request needs (2026-11-15): Messenger with its ID (they sent the code — a hand
   // /confirm stamp has no ID, so we can't message them) and a confirmed WhatsApp.
   hasMessengerLink: Boolean(
      (row as UserRow & { messenger_verified_at?: string | null }).messenger_verified_at &&
      (row as UserRow & { messenger_psid?: string | null }).messenger_psid
   ),
   whatsappVerified: Boolean((row as UserRow & { whatsapp_verified_at?: string | null }).whatsapp_verified_at),
   isTest: (row as UserRow & { is_test?: boolean | null }).is_test === true,
   reachGiven: Boolean((row as UserRow & { reach_at?: string | null }).reach_at),
   incomeType: (row as UserRow & { income_type?: string | null }).income_type ?? undefined,
   paydayType: (row as UserRow & { payday_type?: string | null }).payday_type ?? undefined,
   paydayStart: (row as UserRow & { payday_start?: number | null }).payday_start ?? undefined,
   paydayEnd: (row as UserRow & { payday_end?: number | null }).payday_end ?? undefined,
   paydayDays: (row as UserRow & { payday_days?: number[] | null }).payday_days ?? undefined,
   gapReasons: (row as UserRow & { gap_reasons?: string[] | null }).gap_reasons ?? undefined,
   monthlyIncome: (row as any).monthly_income ?? undefined,
   monthlyExpenses: (row as any).monthly_expenses ?? undefined,
   otherIncome: (row as any).other_income ?? undefined,
   profession: (row as any).profession ?? undefined,
   incomeDescription: (row as any).income_description ?? undefined,
   notifAccountActivity: (row as UserRow & { notif_account_activity?: boolean | null }).notif_account_activity ?? true,
   notifTransactionActivity: (row as UserRow & { notif_transaction_activity?: boolean | null }).notif_transaction_activity ?? true,
   notifBlogs: (row as UserRow & { notif_blogs?: boolean | null }).notif_blogs ?? false,
   notifPush: (row as UserRow & { notif_push?: boolean | null }).notif_push ?? true,
   createdAt: row.created_at,
   updatedAt: row.updated_at
});

// getUser() is a round trip to the auth server (and 5 queries on our database) every time; the profile
// refreshes it on (polls, every step of onboarding) were most of the app's /auth/v1/user traffic. Check
// with the server at most every few minutes and use the signed-in session in between. Safe: every
// database read and write still verifies the session token, and sign-out clears the session.
const AUTH_SERVER_CHECK_MS = 5 * 60_000;
let lastAuthServerCheck = { at: 0, userId: '' };

type AuthClient = ReturnType<typeof supabaseClient>;
type AuthUserResult = Awaited<ReturnType<AuthClient['auth']['getUser']>>;
type AuthSession = Awaited<ReturnType<AuthClient['auth']['getSession']>>['data']['session'];

// The session kept in this browser (no network unless its token has run out).
const readSession = async (supabase: AuthClient): Promise<AuthSession> => {
   try {
      const {
         data: { session }
      } = await supabase.auth.getSession();
      return session ?? null;
   } catch {
      return null;
   }
};

let authServerCheckInFlight: { token: string; request: Promise<AuthUserResult> } | null = null;

// The auth server's last good answer, for the few cards that need the server's own copy of the account
// (email, linked sign-ins) and not the one saved in this browser: see readServerAuthUser.
const SERVER_ANSWER_MAX_AGE_MS = 60_000;
let serverAuthAnswer: { token: string; at: number; user: SupabaseAuthUser } | null = null;
// Goes up each time the answer is dropped, so a question sent before the drop is not remembered after it.
let serverAuthAnswerDrops = 0;

const dropServerAuthAnswer = (): void => {
   serverAuthAnswer = null;
   authServerCheckInFlight = null;
   serverAuthAnswerDrops += 1;
};

/** Every auth event goes through here: signed out, another account, or account details changed = ask the server again. */
export const dropServerAuthAnswerOn = (event: string, session: { user?: { id: string } | null } | null): void => {
   const isOtherAccount = Boolean(session?.user && serverAuthAnswer && session.user.id !== serverAuthAnswer.user.id);
   if (event === 'SIGNED_OUT' || event === 'USER_UPDATED' || isOtherAccount) dropServerAuthAnswer();
};

// Waiting for something that is often finished in another browser, with no event here: a guest confirming
// their email, a former guest without a password, a new email not confirmed yet. Always asked again.
const isWaitingElsewhere = (user: SupabaseAuthUser): boolean =>
   Boolean(user.is_anonymous || user.new_email || (user.user_metadata?.guest_email && user.user_metadata?.passwordless === true));

/**
 * Asks the auth server who is signed in. Callers that ask at the same moment (app boot: the session
 * check plus every screen that refreshes the profile on mount) share ONE request instead of one each.
 * Only a request still in the air is shared, and only between callers holding the same session token,
 * so a new sign-in never gets the answer for the session before it. A failed answer is never kept.
 */
export const verifyAuthUser = async (supabase: AuthClient = supabaseClient(), knownSession?: AuthSession) => {
   const session = knownSession === undefined ? await readSession(supabase) : knownSession;
   const token = session?.access_token || null;
   let request: Promise<AuthUserResult>;
   if (token && authServerCheckInFlight?.token === token) {
      request = authServerCheckInFlight.request;
   } else {
      const askedAt = Date.now();
      const drops = serverAuthAnswerDrops;
      request = supabase.auth.getUser();
      if (token) {
         const entry = { token, request };
         authServerCheckInFlight = entry;
         const release = () => {
            if (authServerCheckInFlight === entry) authServerCheckInFlight = null;
         };
         request.then(release, release);
         const remember = (user: SupabaseAuthUser | null) => {
            if (drops !== serverAuthAnswerDrops) return;
            const isKept = user && user.id === session?.user?.id && !isWaitingElsewhere(user);
            serverAuthAnswer = isKept ? { token, at: askedAt, user } : null;
         };
         request.then(
            ({ data, error }) => remember(error ? null : data.user),
            () => remember(null)
         );
      }
   }
   const {
      data: { user },
      error
   } = await request;
   lastAuthServerCheck = user && !error ? { at: Date.now(), userId: user.id } : { at: 0, userId: '' };
   return { user, error };
};

/**
 * The signed-in account as the auth SERVER has it, for cards that open with the page: an answer up to a
 * minute old is used again (same session token only), so they don't each ask. Never the copy saved in this
 * browser: that one can be out of date for the email and the linked sign-ins. `maxAgeMs: 0` = right after a
 * change, ask now. Only for what a card shows, never for what an account may do.
 */
export const readServerAuthUser = async ({ maxAgeMs = SERVER_ANSWER_MAX_AGE_MS }: { maxAgeMs?: number } = {}) => {
   const supabase = supabaseClient();
   const session = await readSession(supabase);
   const known = serverAuthAnswer;
   const age = known ? Date.now() - known.at : -1;
   if (known && known.token === session?.access_token && age >= 0 && age < maxAgeMs) return { user: known.user, error: null };
   return verifyAuthUser(supabase, session);
};

const getAuthUser = async (supabase: AuthClient, knownSession?: AuthSession) => {
   let session = knownSession;
   if (Date.now() - lastAuthServerCheck.at < AUTH_SERVER_CHECK_MS) {
      if (session === undefined) session = await readSession(supabase);
      if (session?.user && session.user.id === lastAuthServerCheck.userId) return { user: session.user, error: null };
   }
   return verifyAuthUser(supabase, session);
};

// Several screens ask for the signed-in profile in the same moment (app boot, coming back to the tab).
// They share one read as long as that read has not been SENT yet, so everyone still gets data read
// after they asked: a refresh right after a save never gets an answer from before the save. Shared
// only between callers holding the same session token.
type ProfileLoad = { token: string; promise: Promise<User>; sent: boolean };
let profileLoadWaiting: ProfileLoad | null = null;

/** Tests only: forget the shared auth check and profile read. */
export const resetAuthRequestSharing = (): void => {
   lastAuthServerCheck = { at: 0, userId: '' };
   dropServerAuthAnswer();
   profileLoadWaiting = null;
};

const fetchCurrentUserProfile = async (): Promise<User> => {
   const supabase = supabaseClient();
   const session = await readSession(supabase);
   const token = session?.access_token || null;
   if (!token) return loadCurrentUserProfile(supabase, session, () => undefined);

   const waiting = profileLoadWaiting;
   if (waiting && !waiting.sent && waiting.token === token) return waiting.promise;

   const entry: ProfileLoad = { token, promise: undefined as unknown as Promise<User>, sent: false };
   const markSent = () => {
      entry.sent = true;
      if (profileLoadWaiting === entry) profileLoadWaiting = null;
   };
   profileLoadWaiting = entry;
   entry.promise = loadCurrentUserProfile(supabase, session, markSent).finally(markSent);
   return entry.promise;
};

const loadCurrentUserProfile = async (supabase: AuthClient, session: AuthSession, markSent: () => void): Promise<User> => {
   const { user, error: sessionError } = await getAuthUser(supabase, session);

   if (sessionError || !user) {
      throw sessionError ?? new Error('Unable to resolve authenticated user');
   }

   // Fire-and-forget: log a salted hash of this session's IP for out-of-band
   // fraud detection (borrower & lender from the same place). Throttled, never blocks.
   recordSessionIp(user.id);

   // From here the read is on its way: later callers get a fresh one.
   markSent();
   const { data: profile, error: profileError } = await supabase.from('users').select('*').eq('id', user.id).maybeSingle();

   if (profileError) {
      throw profileError;
   }

   // avatar_url = manually uploaded photo (highest priority)
   // avatar_background = soft color shown behind transparent/background-removed avatars
   // picture    = Google OAuth profile photo
   // photo_url  = Telegram profile photo (written by edge function on sign-in)
   const avatarUrl = (user.user_metadata?.avatar_url ?? user.user_metadata?.picture ?? user.user_metadata?.photo_url) as string | undefined;
   const avatarBackground = user.user_metadata?.avatar_background as string | undefined;
   const displayName = normalizeProfileText(user.user_metadata?.name);

   if (!profile) {
      const ensuredProfile = await ensureUserProfileRow(supabase, user);
      return mapSupabaseRowToUser(ensuredProfile, avatarUrl, displayName, avatarBackground);
   }

   // Seed the display name from the sign-in provider only when the user has none; never overwrite a
   // name they chose with whatever Google/Telegram reports on each login.
   if (displayName && !profile.display_name?.trim()) {
      const { data: syncedProfile, error: syncError } = await supabase
         .from('users')
         .update({ display_name: displayName })
         .eq('id', user.id)
         .select('*')
         .single();

      if (!syncError && syncedProfile) {
         return mapSupabaseRowToUser(syncedProfile, avatarUrl, displayName, avatarBackground);
      }
   }

   return mapSupabaseRowToUser(profile, avatarUrl, profile.display_name?.trim() || displayName, avatarBackground);
};

const fetchUserProfileByUsername = async (username: string): Promise<User> => {
   const supabase = supabaseClient();
   // Cross-user read → safe-columns view (username/display_name/role/verification only; PII is NULL).
   const { data: profile, error } = await supabase.from('public_user_profiles').select('*').eq('username', username).maybeSingle();

   if (error || !profile) {
      throw error ?? new Error('User profile not found');
   }

   return mapSupabaseRowToUser(profile);
};

/*
const fetchEmailByUsername = async (username: string): Promise<string> => {
   const supabase = supabaseClient();
   const { data, error } = await supabase.from('users').select('email').eq('username', username).maybeSingle();

   if (error || !data) {
      throw error ?? new Error('Email not found for username');
   }

   return data.email;
};
*/

const signInWithGoogleCredential = async (credential: string): Promise<User> => {
   const supabase = supabaseClient();
   const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: credential
   });

   if (error) {
      throw error;
   }

   return await fetchCurrentUserProfile();
};

const syncTelegramProfile = async (supabase: SupabaseClientType, userId: string, authData: TelegramAuthData): Promise<void> => {
   const updates = getTelegramProfileUpdates(authData);

   if (Object.keys(updates).length === 0) {
      return;
   }

   const { error } = await supabase.from('users').update(updates).eq('id', userId);
   if (error) throw error;
};

const completeTelegramAuth = async (telegramAuthData: string): Promise<User> => {
   const supabase = supabaseClient();
   const authData = JSON.parse(telegramAuthData) as TelegramAuthData;
   const { data, error } = await supabase.functions.invoke('telegram-login', {
      body: { authData }
   });

   if (error) throw error;
   if (data.error) throw new Error(data.error);

   const { error: sessionError } = await supabase.auth.setSession(data.session);
   if (sessionError) throw sessionError;

   const user = await fetchCurrentUserProfile();
   await syncTelegramProfile(supabase, user.id, authData);
   return await fetchCurrentUserProfile();
};

const defaultUser: User = {
   id: '',
   username: '',
   email: '',
   walletAddress: undefined,
   walletChainId: undefined,
   walletConnectorName: undefined,
   walletProvider: undefined,
   avatarBackground: undefined,
   isWorldId: WorldId.INACTIVE,
   googleId: undefined,
   telegramUsername: undefined,
   telegramId: undefined,
   chatId: undefined,
   nullifierHash: undefined,
   mal: 0,
   nal: 0,
   cs: 0,
   createdAt: '',
   updatedAt: ''
};

const initialState: AuthState = {
   user: defaultUser,
   username: null,
   isLoading: false,
   isAuthChecked: false,
   isSigningOut: false,
   error: null,
   userProfiles: {}
};

export const loginUser = createAsyncThunk(
   'auth/login',
   async ({ email, password, rememberMe = true }: { email: string; password: string; rememberMe?: boolean }) => {
      const supabase = supabaseClient();
      const { error } = await supabase.auth.signInWithPassword({
         email,
         password,
         options: { persistSession: rememberMe }
      });

      if (error) {
         if (error.code === 'email_not_confirmed') {
            // Auto-resend verification email
            const redirectUrl = getAuthRedirectUrl();
            const { error: resendError } = await supabase.auth.resend({
               type: 'signup',
               email,
               options: {
                  emailRedirectTo: redirectUrl
               }
            });

            const emailNotConfirmedError = new Error(
               resendError
                  ? 'Please verify your email before signing in. Check your inbox or request a new verification email.'
                  : 'Please verify your email before signing in. A verification email has been sent to your inbox.'
            );
            (emailNotConfirmedError as Error & { code: string }).code = 'email_not_confirmed';
            throw emailNotConfirmedError;
         }

         // For other errors, throw as-is
         throw error;
      }

      const user = await fetchCurrentUserProfile();
      setLastUsedAuth('email');
      return {
         username: user.username,
         user
      };
   }
);

export const loginWithGoogle = createAsyncThunk('auth/loginWithGoogle', async ({ googleCredential }: { googleCredential: string }) => {
   const user = await signInWithGoogleCredential(googleCredential);
   setLastUsedAuth('google');
   return {
      username: user.username,
      user
   };
});

export const loginWithTelegram = createAsyncThunk('auth/loginWithTelegram', async ({ telegramAuthData }: { telegramAuthData: string }) => {
   const user = await completeTelegramAuth(telegramAuthData);
   setLastUsedAuth('telegram');
   return {
      username: user.username,
      user
   };
});

/**
 * Frees an email held by a sign-up that was started over 2 minutes ago and never finished (never
 * confirmed, never signed in, no profile), so starting again with that email works. Supabase would
 * otherwise refuse the email forever ("already registered"). Never blocks sign-up: a failed call is
 * ignored and the normal checks decide.
 */
const releaseUnfinishedSignup = async (email: string): Promise<void> => {
   try {
      await supabaseClient().rpc('release_unfinished_signup', { p_email: email });
   } catch {
      // Best effort only.
   }
};

/**
 * Undoes a guest sign-up that failed after signing in anonymously: deletes that empty guest login
 * (the database only allows it while it has no email and no profile), then drops the session.
 */
const discardEmptyGuest = async (): Promise<void> => {
   const supabase = supabaseClient();
   try {
      await supabase.rpc('discard_empty_guest');
   } catch {
      // Best effort only: the sign-out below still runs.
   }
   await supabase.auth.signOut({ scope: 'local' });
};

export const registerUser = createAsyncThunk(
   'auth/register',
   async (userData: { username: string; isWorldId: string; password: string; email: string }) => {
      const supabase = supabaseClient();

      // Purge any stale session before signing up. Without this, a leftover session
      // from a previous login (e.g. the user never signed out) gets refreshed by the
      // global auth listener mid-signup and routes them back into the OLD account's
      // dashboard instead of the new email's onboarding flow.
      const {
         data: { session: staleSession }
      } = await supabase.auth.getSession();
      if (staleSession) {
         await supabase.auth.signOut();
         clearClientAuthState();
      }

      // A sign-up with this email they started earlier and never finished must not block this one.
      await releaseUnfinishedSignup(userData.email);

      // Check if email already exists (via a scoped RPC, not a broad users read).
      // If it does, attempt an implicit login with the password they just typed.
      const { data: emailAlreadyExists } = await supabase.rpc('email_exists', { p_email: userData.email });

      if (emailAlreadyExists) {
         return resolveExistingAccount(supabase, userData.email, userData.password);
      }

      const redirectUrl = getAuthRedirectUrl();

      const { data, error } = await supabase.auth.signUp({
         email: userData.email,
         password: userData.password,
         options: {
            emailRedirectTo: redirectUrl,
            data: {
               username: userData.username,
               is_world_id: userData.isWorldId
            }
         }
      });

      // Handle actual signup errors (network issues, invalid data, etc.)
      if (error) {
         // If the user already exists, fall back to an implicit login with the typed password.
         if (error.message.toLowerCase().includes('already registered') || error.status === 422) {
            return resolveExistingAccount(supabase, userData.email, userData.password);
         }
         throw error;
      }

      if (isObfuscatedExistingSignupUser(data.user)) {
         return resolveExistingAccount(supabase, userData.email, userData.password);
      }

      const {
         data: { session }
      } = await supabase.auth.getSession();

      if (session?.user) {
         const user = await fetchCurrentUserProfile();
         return {
            username: user.username,
            user,
            isNewUser: true as const
         };
      }

      return {
         username: userData.username,
         isNewUser: true as const,
         needsEmailVerification: true as const
      };
   }
);

export type OtpChannel = 'sms' | 'email';
export type OtpTarget = { channel: 'sms'; phone: string } | { channel: 'email'; email: string };
export type OtpMode = 'signin' | 'signup';

// What a stale-session cleanup before a code sign-in must NOT wipe: an invite code or shared
// request they arrived with, attribution, where to go after signing in, testing flags.
const KEEP_THROUGH_OTP_LOCAL = [
   PENDING_INVITE_STORAGE_KEY,
   TEAM_CODE_STORAGE_KEY,
   CODE_STEP_KEY,
   FIRST_TOUCH_STORAGE_KEY,
   AUTH_NEXT_STORAGE_KEY,
   LAST_USED_AUTH_STORAGE_KEY,
   SMS_TEST_FLAG_KEY,
   'force_ph'
];
// The email whose code was sent for a waiting guest account (checked as an email-change code).
// sessionStorage so a reload of the code page in this tab still checks it the right way.
const GUEST_CODE_EMAIL_KEY = 'moodeng.guestCodeEmail';
const KEEP_THROUGH_OTP_SESSION = [PENDING_SHARED_REQUEST_KEY, GUEST_CODE_EMAIL_KEY];

/**
 * This browser moved to another account: forget what the one before left here (its profile, its Instant Wallet login).
 * Payments sent but not recorded yet stay: each names its account and is finished when that account is back.
 */
export const clearPreviousAccountData = (): void =>
   clearClientAuthState({
      keepLocal: [...KEEP_THROUGH_OTP_LOCAL, PENDING_PAYMENTS_STORAGE_KEY],
      keepSession: KEEP_THROUGH_OTP_SESSION
   });

const writeGuestCodeEmail = (email: string | null) => {
   try {
      if (email) sessionStorage.setItem(GUEST_CODE_EMAIL_KEY, email.trim().toLowerCase());
      else sessionStorage.removeItem(GUEST_CODE_EMAIL_KEY);
   } catch {
      // Storage blocked: the code is then checked as a normal sign-in code.
   }
};

const isGuestCodeEmail = (email: string) => {
   try {
      return sessionStorage.getItem(GUEST_CODE_EMAIL_KEY) === email.trim().toLowerCase();
   } catch {
      return false;
   }
};

/**
 * True when a guest account was waiting on this email and a code for it was mailed (forgot-password
 * edge function, guest_code action). Any failure → false, and the normal sign-in code goes out.
 */
const sendGuestAccountCode = async (email: string): Promise<boolean> => {
   const supabase = supabaseClient();
   try {
      const { data: waiting } = await supabase.rpc('guest_awaiting_email', { p_email: email.trim() });
      if (waiting !== true) return false;
      const { data, error } = await supabase.functions.invoke('forgot-password', {
         body: { action: 'guest_code', email: email.trim() }
      });
      return !error && (data as { guest?: boolean } | null)?.guest === true;
   } catch {
      return false;
   }
};

/**
 * Sends a one-time sign-in code by SMS (PH numbers, through the Send SMS hook and UniSMS) or email.
 * Sign-up creates the account on first use; sign-in never does (Supabase then answers "Signups
 * not allowed for otp", shown as "No Moodeng account uses this number/email").
 */
export const requestOtpCode = createAsyncThunk('auth/requestOtpCode', async (params: OtpTarget & { mode: OtpMode }) => {
   const supabase = supabaseClient();
   const { mode, ...target } = params;
   const shouldCreateUser = mode === 'signup';
   // No new account by text code (phoneAuth.ts, SMS_SIGNUP_ON), whatever screen asked for it.
   if (shouldCreateUser && target.channel === 'sms' && !isSmsSignupEnabled()) throw new Error(SIGNUP_NEEDS_EMAIL_MESSAGE);

   // No text codes at all (phoneAuth.ts, SMS_CODES_ON): the log-in box opens the Messenger link instead.
   if (target.channel === 'sms' && !areSmsCodesOn()) throw new Error('Text codes are not available right now. Use your email instead.');

   const {
      data: { session: staleSession }
   } = await supabase.auth.getSession();

   // A guest account (email-first sign-up in Facebook's browser) waiting on this email: send them a
   // code for THAT account, so signing in here doesn't create a second, empty one.
   const guestCode = target.channel === 'email' && (await sendGuestAccountCode(target.email));
   writeGuestCodeEmail(guestCode && target.channel === 'email' ? target.email : null);

   // user_metadata is only applied when the account is created. `passwordless` tells Account
   // settings and onboarding that this account has no password yet.
   const { error } = guestCode
      ? { error: null }
      : target.channel === 'sms'
        ? await supabase.auth.signInWithOtp({
             phone: target.phone,
             options: { shouldCreateUser, data: { username: generatePhoneUsername(), passwordless: true } }
          })
        : await supabase.auth.signInWithOtp({
             email: target.email,
             options: {
                shouldCreateUser,
                emailRedirectTo: getAuthRedirectUrl(),
                data: { username: target.email.split('@')[0], passwordless: true }
             }
          });

   // Nothing is signed out until the code is on its way: a refused request (no account for that
   // email, rate limit) must never cost the session they're in.
   if (error) throw error;

   // Same reason as registerUser: a leftover session from another account must not be refreshed
   // mid-sign-in and route them back into that old account. Local only: don't sign that account
   // out on its other devices. A guest (anonymous) session stays until the code is checked
   // (verifyOtpCode): it's their only way back in, and the code may never arrive.
   if (staleSession && !staleSession.user?.is_anonymous) {
      await supabase.auth.signOut({ scope: 'local' });
      clearClientAuthState({ keepLocal: KEEP_THROUGH_OTP_LOCAL, keepSession: KEEP_THROUGH_OTP_SESSION });
   }
   return { channel: target.channel };
});

export class GuestEmailTakenError extends Error {
   constructor() {
      super('This email already has a Moodeng account.');
      this.name = 'GuestEmailTakenError';
   }
}

/**
 * Email-first sign-up (Facebook/Messenger browsers, guest_signup_enabled): no code now. Creates a
 * guest (anonymous) account and attaches the email as a pending change, which mails a link + code.
 * They confirm it and set a password after connecting Facebook (GuestAccountGate); the link also
 * signs them back in from any browser if this one loses its session.
 */
export const startGuestSignup = createAsyncThunk('auth/startGuestSignup', async ({ email }: { email: string }) => {
   const supabase = supabaseClient();

   const { data: taken } = await supabase.rpc('email_exists', { p_email: email });
   if (taken === true) throw new GuestEmailTakenError();

   const {
      data: { session: staleSession }
   } = await supabase.auth.getSession();

   // Already a guest on this browser (tapped again, or back after Facebook reloaded the page): keep
   // that account and its progress. Signing it out would lose it, since its email isn't confirmed.
   if (staleSession?.user?.is_anonymous) {
      const pendingEmail = staleSession.user.new_email || (staleSession.user.user_metadata?.guest_email as string | undefined);
      if (pendingEmail?.toLowerCase() !== email.toLowerCase()) await resendGuestEmail(email);
      const user = await fetchCurrentUserProfile();
      setLastUsedAuth('email');
      return { username: user.username, user };
   }

   // Same reason as requestOtpCode: never continue inside a leftover session from another account.
   if (staleSession) {
      await supabase.auth.signOut({ scope: 'local' });
      clearClientAuthState({ keepLocal: KEEP_THROUGH_OTP_LOCAL, keepSession: KEEP_THROUGH_OTP_SESSION });
   }

   // An unfinished sign-up with this email (e.g. a code never entered) would make Supabase refuse it.
   await releaseUnfinishedSignup(email);

   const { error: guestError } = await supabase.auth.signInAnonymously({
      options: { data: { username: email.split('@')[0], passwordless: true, guest_email: email } }
   });
   if (guestError) throw guestError;

   const { error: emailError } = await supabase.auth.updateUser({ email }, { emailRedirectTo: getAuthRedirectUrl() });
   if (emailError) {
      await discardEmptyGuest();
      if (emailError.code === 'email_exists' || /already been registered|already exists/i.test(emailError.message)) {
         throw new GuestEmailTakenError();
      }
      throw emailError;
   }

   const user = await fetchCurrentUserProfile();
   setLastUsedAuth('email');
   return { username: user.username, user };
});

/** The email a guest typed at sign-up (pending until they confirm it). */
export const getGuestPendingEmail = async (): Promise<string | null> => {
   const { user } = await readServerAuthUser({ maxAgeMs: 0 });
   if (!user?.is_anonymous) return null;
   return user.new_email || (user.user_metadata?.guest_email as string | undefined) || null;
};

/**
 * A former guest who confirmed their email (often by the emailed link, in another browser) but
 * hasn't set a password yet.
 */
export const convertedGuestNeedsPassword = async (): Promise<boolean> => {
   const { user } = await readServerAuthUser();
   return Boolean(user && !user.is_anonymous && user.user_metadata?.guest_email && user.user_metadata?.passwordless === true);
};

/**
 * Mails the guest's confirmation link + code again (optionally to a corrected address). Also how a
 * phone guest adds their first email. guest_email marks them as a converted guest, so they're asked
 * for a password after confirming, wherever they confirm.
 */
export const resendGuestEmail = async (email: string): Promise<void> => {
   await releaseUnfinishedSignup(email);
   const { error } = await supabaseClient().auth.updateUser(
      { email, data: { guest_email: email } },
      { emailRedirectTo: getAuthRedirectUrl() }
   );
   if (error) {
      if (error.code === 'email_exists' || /already been registered|already exists/i.test(error.message)) {
         throw new GuestEmailTakenError();
      }
      throw error;
   }
};

/** Last step for a guest whose email is confirmed: set a password, so they can sign in anywhere. */
export const setGuestPassword = createAsyncThunk('auth/setGuestPassword', async ({ password }: { password: string }) => {
   const { error } = await supabaseClient().auth.updateUser({ password, data: { passwordless: false } });
   if (error) throw error;
   return await fetchCurrentUserProfile();
});

/** Checks the code from requestOtpCode and signs the person in. */
export const verifyOtpCode = createAsyncThunk('auth/verifyOtpCode', async (params: OtpTarget & { token: string }) => {
   const supabase = supabaseClient();
   const {
      data: { session: priorSession }
   } = await supabase.auth.getSession();
   const { data, error } =
      params.channel === 'sms'
         ? await supabase.auth.verifyOtp({ phone: params.phone, token: params.token, type: 'sms' })
         : isGuestCodeEmail(params.email)
           ? // A waiting guest account's code: confirms its pending email and signs into it.
             await supabase.auth.verifyOtp({ email: params.email.trim().toLowerCase(), token: params.token, type: 'email_change' })
           : await supabase.auth.verifyOtp({ email: params.email, token: params.token, type: 'email' });

   if (error) throw error;
   if (params.channel === 'email') writeGuestCodeEmail(null);

   // A guest session that requestOtpCode kept: the code worked, so drop that guest's cached data
   // now (the new session is in cookies, which this doesn't touch).
   if (priorSession?.user?.is_anonymous && priorSession.user.id !== data.user?.id) {
      clearClientAuthState({ keepLocal: KEEP_THROUGH_OTP_LOCAL, keepSession: KEEP_THROUGH_OTP_SESSION });
   }

   // New account = no profile row yet (fetchCurrentUserProfile creates it just below).
   let isNewUser = false;
   if (data.user?.id) {
      const { data: existingProfile } = await supabase.from('users').select('id').eq('id', data.user.id).maybeSingle();
      isNewUser = !existingProfile;
   }

   const user = await fetchCurrentUserProfile();
   setLastUsedAuth(params.channel === 'sms' ? 'phone' : 'email');
   return { username: user.username, user, isNewUser };
});

export const registerWithGoogle = createAsyncThunk(
   'auth/registerWithGoogle',
   async ({ googleCredential }: { googleCredential: string }) => {
      const user = await signInWithGoogleCredential(googleCredential);
      return {
         username: user.username,
         user
      };
   }
);

export const registerWithTelegram = createAsyncThunk(
   'auth/registerWithTelegram',
   async ({ telegramAuthData }: { telegramAuthData: string }) => {
      const user = await completeTelegramAuth(telegramAuthData);
      return {
         username: user.username,
         user
      };
   }
);

export const fetchUser = createAsyncThunk('auth/fetchUser', async () => fetchCurrentUserProfile());

export const getUserProfile = createAsyncThunk('auth/getUserProfile', async (username: string) => {
   const user = await fetchUserProfileByUsername(username);
   return { user };
});

// Batch fetch multiple user profiles by usernames in a single query
export const fetchUserProfiles = createAsyncThunk('auth/fetchUserProfiles', async (userIds: string[]) => {
   if (userIds.length === 0) return { users: [] };

   const supabase = supabaseClient();
   const uniqueUserIds = [...new Set(userIds)]; // Remove duplicates

   // Cross-user read → safe-columns view (username/display_name/role/verification only; PII is NULL).
   const { data: profiles, error } = await supabase.from('public_user_profiles').select('*').in('id', uniqueUserIds);

   if (error) {
      throw error;
   }

   return { users: (profiles || []).map((profile) => mapSupabaseRowToUser(profile)) };
});

/**
 * Phone sign-ups start on a made-up moodeng-ab12cd handle and are never asked for a username; the
 * first time they save a name, swap it for one built from the name (mariasantos, mariasantos2…).
 * Best effort: on any failure they keep the handle and the next name save tries again.
 */
const replaceGeneratedUsername = async (userId: string, displayName: string) => {
   const supabase = supabaseClient();
   const { data: row } = await supabase.from('users').select('username').eq('id', userId).maybeSingle();
   if (!hasGeneratedUsername(row?.username)) return;
   for (const candidate of usernameCandidatesFromName(displayName)) {
      const { error } = await supabase.from('users').update({ username: candidate }).eq('id', userId).like('username', 'moodeng-%');
      // 23505 = users.username UNIQUE: taken, try the next one.
      if (error?.code !== '23505') return;
   }
};

export const updateUser = createAsyncThunk('auth/updateUser', async (userData: UpdateUserPayload) => {
   const supabase = supabaseClient();
   const {
      data: { user },
      error: sessionError
   } = await supabase.auth.getUser();

   if (sessionError || !user) {
      throw sessionError ?? new Error('No authenticated user to update');
   }

   if (
      userData.email ||
      userData.password ||
      userData.displayName !== undefined ||
      userData.avatarUrl !== undefined ||
      userData.avatarBackground !== undefined
   ) {
      const nextMetadata =
         userData.displayName !== undefined || userData.avatarUrl !== undefined || userData.avatarBackground !== undefined
            ? {
                 ...(user.user_metadata ?? {}),
                 ...(userData.displayName !== undefined ? { name: userData.displayName } : {}),
                 ...(userData.avatarUrl !== undefined ? { avatar_url: userData.avatarUrl } : {}),
                 ...(userData.avatarBackground !== undefined ? { avatar_background: userData.avatarBackground } : {})
              }
            : undefined;

      const { error } = await supabase.auth.updateUser({
         email: userData.email ?? undefined,
         password: userData.password ?? undefined,
         data: nextMetadata
      });

      if (error) {
         throw error;
      }
   }

   const updates: Database['public']['Tables']['users']['Update'] = {};
   if (userData.username) updates.username = userData.username;
   if (userData.displayName !== undefined) updates.display_name = userData.displayName;
   if (userData.email) updates.email = userData.email;
   if (userData.walletAddress !== undefined) updates.wallet_address = userData.walletAddress;
   if (userData.walletChainId !== undefined) updates.wallet_chain_id = userData.walletChainId;
   if (userData.walletConnectorName !== undefined) updates.wallet_connector_name = userData.walletConnectorName;
   if (userData.walletProvider !== undefined) updates.wallet_provider = userData.walletProvider;
   if (userData.walletAddress !== undefined || userData.walletProvider !== undefined || userData.walletConnectorName !== undefined) {
      updates.wallet_connected_at = userData.walletAddress === null ? null : new Date().toISOString();
   }
   if (userData.telegramUsername !== undefined) updates.telegram_username = userData.telegramUsername;

   if (Object.keys(updates).length === 0) {
      return await fetchCurrentUserProfile();
   }

   const { error: updateError } = await supabase.from('users').update(updates).eq('id', user.id);

   if (updateError) {
      const isWalletMetadataSchemaMismatch =
         updateError.code === '42703' &&
         (userData.walletProvider !== undefined || userData.walletConnectorName !== undefined || userData.walletChainId !== undefined);

      if (isWalletMetadataSchemaMismatch && userData.walletAddress) {
         const fallbackUpdates: Database['public']['Tables']['users']['Update'] = {
            wallet_address: userData.walletAddress
         };
         const { error: fallbackError } = await supabase.from('users').update(fallbackUpdates).eq('id', user.id);

         if (!fallbackError) {
            return await fetchCurrentUserProfile();
         }
      }

      throw updateError;
   }

   if (userData.displayName && !userData.username) await replaceGeneratedUsername(user.id, userData.displayName);
   if (userData.walletAddress) clarityEvent('wallet_connected');
   return await fetchCurrentUserProfile();
});

/**
 * Confirms a pending email-address change by verifying the one-time code sent to the
 * new address, then writes the new email to `public.users` only after Supabase Auth
 * has confirmed the change. This avoids the old behavior where `users.email` (and thus
 * notification routing) updated immediately, before the user ever proved they own the
 * new inbox.
 */
export const confirmEmailChange = createAsyncThunk(
   'auth/confirmEmailChange',
   async ({ email, token }: { email: string; token: string }) => {
      const supabase = supabaseClient();

      const { error: verifyError } = await supabase.auth.verifyOtp({
         email,
         token,
         type: 'email_change'
      });

      if (verifyError) {
         throw verifyError;
      }

      const {
         data: { user },
         error: sessionError
      } = await supabase.auth.getUser();

      if (sessionError || !user) {
         throw sessionError ?? new Error('No authenticated user to update');
      }

      const { error: updateError } = await supabase.from('users').update({ email }).eq('id', user.id);

      if (updateError) {
         throw updateError;
      }

      return await fetchCurrentUserProfile();
   }
);

export interface BorrowerContextPayload {
   incomeType: string;
   paydayType: string;
   paydayStart?: number | null;
   paydayEnd?: number | null;
   /** The exact day(s) from the day picker ([] = "My pay day changes"); undefined = leave users.payday_days as it is. */
   paydayDays?: number[];
   gapReasons?: string[];
   monthlyIncome?: string;
   monthlyExpenses?: string;
   otherIncome?: string;
   profession?: string;
   incomeDescription?: string;
}

/** Save borrower context (income/payday/gap info) to the user's profile. Done once after first loan request. */
export const updateBorrowerContext = createAsyncThunk('auth/updateBorrowerContext', async (payload: BorrowerContextPayload) => {
   const supabase = supabaseClient();
   const { user, error: sessionError } = await getAuthUser(supabase);

   if (sessionError || !user) throw sessionError ?? new Error('Not authenticated');

   const { data: updatedRow, error } = await supabase
      .from('users')
      .update({
         income_type: payload.incomeType,
         payday_type: payload.paydayType,
         payday_start: payload.paydayStart ?? null,
         payday_end: payload.paydayEnd ?? null,
         ...(payload.paydayDays ? { payday_days: payload.paydayDays, payday_days_at: new Date().toISOString() } : {}),
         gap_reasons: payload.gapReasons ?? [],
         monthly_income: payload.monthlyIncome ?? null,
         monthly_expenses: payload.monthlyExpenses ?? null,
         other_income: payload.otherIncome ?? null,
         profession: payload.profession ?? null,
         income_description: payload.incomeDescription ?? null
      } as Record<string, unknown>)
      .eq('id', user.id)
      .select('*')
      .single();

   if (error || !updatedRow) throw error ?? new Error('Failed to save borrower context');

   return mapSupabaseRowToUser(updatedRow);
});

/** Save just their job (the loan request asks for it when the profile has none). */
export const updateProfession = createAsyncThunk('auth/updateProfession', async (profession: string) => {
   const supabase = supabaseClient();
   const { user, error: sessionError } = await getAuthUser(supabase);
   if (sessionError || !user) throw sessionError ?? new Error('Not authenticated');
   const { data: updatedRow, error } = await supabase
      .from('users')
      .update({ profession: profession.trim().slice(0, 60) } as Record<string, unknown>)
      .eq('id', user.id)
      .select('*')
      .single();
   if (error || !updatedRow) throw error ?? new Error('Failed to save your job');
   return mapSupabaseRowToUser(updatedRow);
});

/** Set user_role in Supabase. Single source of truth for role-based routing. */
export const updateUserRole = createAsyncThunk('auth/updateUserRole', async (role: UserRole) => {
   const supabase = supabaseClient();
   const { user, error: sessionError } = await getAuthUser(supabase);

   if (sessionError || !user) {
      throw sessionError ?? new Error('Not authenticated');
   }

   const { data: updatedRow, error } = await supabase.from('users').update({ user_role: role }).eq('id', user.id).select('*').single();

   if (error || !updatedRow) {
      throw error ?? new Error('Failed to update user role');
   }

   return mapSupabaseRowToUser(updatedRow);
});

export const logoutUser = createAsyncThunk('auth/logout', async () => {
   const supabase = supabaseClient();
   // Detach this device's push row while the session can still delete it, so a signed-out phone
   // stops receiving the previous account's loan alerts. Never blocks sign-out.
   await detachPushSubscriptionForSignOut().catch((error) => console.warn('Push detach on sign-out failed', error));
   const { error } = await supabase.auth.signOut();

   if (error) {
      throw error;
   }

   clearAuthCookieClient();
   clearLandingSessionCookie();
   // Wipe persisted redux + per-user cache so the next login/signup starts on a
   // clean slate and never shows the previous account's data.
   clearClientAuthState();
   return null;
});

const authSlice = createSlice({
   name: 'auth',
   initialState,
   reducers: {
      clearError: (state) => {
         state.error = null;
      },
      setUsername: (state, action) => {
         state.username = action.payload;
      },
      clearAuth: (state) => {
         state.user = defaultUser;
         state.username = null;
         // Signed out means nothing of ours is loading; a leftover true keeps ProtectedRoute on <Loading />.
         state.isLoading = false;
         state.error = null;
         state.userProfiles = {};
      },
      setAuthChecked: (state) => {
         state.isAuthChecked = true;
      },
      setPreviewAuth: (state, action) => {
         const isFilled = action.payload === 'filled';
         const needsRoleSelection = action.payload === 'no-role';
         state.user = {
            ...defaultUser,
            id: 'preview-borrower',
            username: 'alexc_ph',
            displayName: 'alexc_ph',
            email: 'preview@moodeng.local',
            walletAddress: '0x71c92A46A238AEeB8D4502aE43B709d7E75B9d42',
            walletProvider: 'base_wallet',
            walletConnectorName: 'Base Account',
            isWorldId: isFilled ? WorldId.ACTIVE : WorldId.INACTIVE,
            cs: isFilled ? 60 : 0,
            mal: isFilled ? 1 : 0,
            nal: isFilled ? 1 : 0,
            userRole: needsRoleSelection ? undefined : 'borrower',
            createdAt: '2026-05-01T00:00:00.000Z',
            updatedAt: '2026-05-06T00:00:00.000Z'
         };
         state.username = state.user.username;
         state.isAuthChecked = true;
      }
   },
   extraReducers: (builder) => {
      builder
         .addCase(loginUser.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(loginUser.fulfilled, (state, action) => {
            state.isLoading = false;
            state.username = action.payload.username ?? null;
            state.user = action.payload.user;
         })
         .addCase(loginUser.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(loginWithGoogle.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(loginWithGoogle.fulfilled, (state, action) => {
            state.isLoading = false;
            state.username = action.payload.username ?? null;
            state.user = action.payload.user;
         })
         .addCase(loginWithGoogle.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(loginWithTelegram.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(loginWithTelegram.fulfilled, (state, action) => {
            state.isLoading = false;
            state.username = action.payload.username ?? null;
            state.user = action.payload.user;
         })
         .addCase(loginWithTelegram.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(registerUser.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(registerUser.fulfilled, (state, action) => {
            state.isLoading = false;
            const p = action.payload;
            // Implicit login (existing account, correct password) and brand-new
            // signups with an immediate session both carry a `user` — sign them in.
            if ('user' in p && p.user) {
               state.username = p.username ?? null;
               state.user = p.user;
               return;
            }
            // Existing account with a wrong/absent password — leave state untouched;
            // the signup form surfaces the actionable existing-account notice.
            if ('isExistingUser' in p && p.isExistingUser) {
               return;
            }
            if ('needsEmailVerification' in p && p.needsEmailVerification) {
               state.user = defaultUser;
               state.username = null;
            }
         })
         .addCase(registerUser.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(verifyOtpCode.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(verifyOtpCode.fulfilled, (state, action) => {
            state.isLoading = false;
            state.username = action.payload.username;
            state.user = action.payload.user;
         })
         .addCase(startGuestSignup.fulfilled, (state, action) => {
            state.username = action.payload.username;
            state.user = action.payload.user;
         })
         .addCase(setGuestPassword.fulfilled, (state, action) => {
            state.user = action.payload;
         })
         .addCase(verifyOtpCode.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(registerWithGoogle.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(registerWithGoogle.fulfilled, (state, action) => {
            state.isLoading = false;
            state.username = action.payload.username;
            state.user = action.payload.user;
         })
         .addCase(registerWithGoogle.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(registerWithTelegram.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(registerWithTelegram.fulfilled, (state, action) => {
            state.isLoading = false;
            state.username = action.payload.username;
            state.user = action.payload.user;
         })
         .addCase(registerWithTelegram.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(fetchUser.pending, (state) => {
            state.isLoading = true;
            state.error = null;
         })
         .addCase(fetchUser.fulfilled, (state, action) => {
            state.isLoading = false;
            state.user = keepRecentEqual(state.user ? original(state.user) : null, action.payload);
            state.username = action.payload.username;
         })
         .addCase(fetchUser.rejected, (state, action) => {
            state.isLoading = false;
            state.error = (action.error.message as string) || null;
         })
         .addCase(updateUser.fulfilled, (state, action) => {
            state.user = action.payload;
            state.username = action.payload.username;
         })
         .addCase(updateUser.rejected, (state, action) => {
            state.error = (action.error.message as string) || null;
         })
         .addCase(updateUserRole.fulfilled, (state, action) => {
            state.user = action.payload;
         })
         .addCase(updateUserRole.rejected, (state, action) => {
            state.error = (action.error.message as string) || null;
         })
         .addCase(updateBorrowerContext.fulfilled, (state, action) => {
            state.user = action.payload;
         })
         .addCase(updateProfession.fulfilled, (state, action) => {
            state.user = action.payload;
         })
         .addCase(fetchUserProfiles.fulfilled, (state, action) => {
            // Ensure userProfiles exists (for redux-persist rehydration compatibility)
            if (!state.userProfiles) {
               state.userProfiles = {};
            }
            // Store fetched user profiles in the userProfiles map
            for (const user of action.payload.users) {
               state.userProfiles[user.id] = user;
            }
         })
         .addCase(logoutUser.pending, (state) => {
            state.isSigningOut = true;
         })
         .addCase(logoutUser.rejected, (state) => {
            state.isSigningOut = false;
         })
         .addCase(logoutUser.fulfilled, (state) => {
            state.isSigningOut = false;
            state.user = defaultUser;
            state.username = null;
            state.error = null;
            state.userProfiles = {};
         })
         // Handle redux-persist rehydration
         .addMatcher(
            (action) => action.type === 'persist/REHYDRATE',
            (state) => {
               // Keep the last visible profile during session recovery so app navigation
               // does not flash back to the public state while Supabase confirms auth.
               // AuthInitializer still clears it when Supabase confirms there is no session.
               state.isAuthChecked = false;
               state.isSigningOut = false;
            }
         );
   }
});

export const { clearError, setUsername, clearAuth, setAuthChecked, setPreviewAuth } = authSlice.actions;
export const me = fetchUser;
export const login = loginUser;
export const register = registerUser;
export const logout = logoutUser;
export const profile = getUserProfile;
export default authSlice.reducer;
