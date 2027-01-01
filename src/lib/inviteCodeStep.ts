// "Who invited you?" — a typed code at sign-up. It was the first screen of /sign-up and /screen from 2026-11-21 (friends
// signed up without the affiliate's code) to 2026-12-28 (George: about 1 in 5 left there and almost nobody had a code).
// Now it is behind the small "Have an invite code?" link on the sign-up screen, and Account settings asks
// everyone without a code before their first request. The code is parked here and attached right after sign-up by the
// same code paths a /screen/CODE or /invite/CODE link uses.
import { readParkedAffiliateInvite } from '@/lib/affiliateInvite';
import { isBlockedInvite } from '@/lib/blockedInvite';
import { normalizeInviteCode, readPendingInvite, rememberPendingInvite } from '@/lib/friendReferrals';
import { getLastUsedAuth } from '@/lib/lastUsedAuth';
import { isPersonalInviteCode, parkTeamCode, readParkedTeamCode } from '@/lib/preScreening';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** When they answered it (a code or "No one invited me"), so the link isn't offered again. */
export const CODE_STEP_KEY = 'md_code_step';
const ASK_AGAIN_AFTER_MS = 7 * 86_400_000;

export type InviteSuggestion = { code: string; inviter: string | null };

export const cleanInviteInput = (raw: string) =>
   raw
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 24);

/** The one code their typing points to (server: suggest_invite_code). Never throws — no suggestion instead. */
export async function suggestInviteCode(raw: string): Promise<InviteSuggestion | null> {
   const text = cleanInviteInput(raw);
   if (text.length < 2) return null;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('suggest_invite_code', { p_text: text });
      if (error || !Array.isArray(data) || !data[0]) return null;
      const row = data[0] as { code?: unknown; inviter?: unknown };
      if (typeof row.code !== 'string' || !row.code) return null;
      return { code: row.code.toUpperCase(), inviter: typeof row.inviter === 'string' && row.inviter ? row.inviter : null };
   } catch {
      return null;
   }
}

/** Before sign-up: a personal code waits like an /invite/CODE link, a team code like /screen/CODE. */
export function parkInviteCode(code: string): void {
   const clean = normalizeInviteCode(code);
   if (isBlockedInvite(clean)) return;
   if (isPersonalInviteCode(clean)) rememberPendingInvite(clean);
   else parkTeamCode(clean);
   markCodeStepDone();
}

export function markCodeStepDone(): void {
   try {
      window.localStorage.setItem(CODE_STEP_KEY, String(Date.now()));
   } catch {
      // Storage blocked: they may see the link once more.
   }
}

export const codeStepDone = (now = Date.now()) => {
   try {
      const at = Number(window.localStorage.getItem(CODE_STEP_KEY));
      return Number.isFinite(at) && at > 0 && now - at < ASK_AGAIN_AFTER_MS;
   } catch {
      return false;
   }
};

/**
 * Show the link unless they already answered, or a link already brought a code (or an affiliate invite). Never on a
 * phone someone has signed in on before: that is a returning borrower who got signed out (George, 2026-12-26). A new
 * person on a shared phone finds the code box in Account settings.
 */
export const shouldAskInviteCodeSignedOut = () =>
   getLastUsedAuth() === null && !codeStepDone() && !readParkedTeamCode() && !readPendingInvite() && !readParkedAffiliateInvite();
