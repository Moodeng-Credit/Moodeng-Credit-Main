// A password-locked PDF sent as proof of income (pre-screening, /documents, a file in the Messenger chat):
// before anyone is asked, try the passwords its provider publishes, worked out from the borrower's OWN account
// (statementPasswords.ts, the same rules the statement step uses; fix round 2026-11-30). Only when none opens it
// does the existing ask go out (#1913 lockedPdfAsk.ts / the resend card).
// Every candidate and the password that worked live in memory for this one read only: never stored, never
// logged, never sent to the AI (the reader gets the PDF's text). What is kept: how it was opened ('standard'
// when a published rule did it), and nothing else.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getDocumentProxy } from 'npm:unpdf@1.8.1';

import { type PasswordAccount, passwordCandidates, type PdfProvider } from './statementPasswords.ts';

/** Does this password open the PDF? (unpdf; a wrong one throws PasswordException). */
export const opensWith = async (bytes: Uint8Array, password: string): Promise<boolean> => {
   try {
      const pdf = await getDocumentProxy(new Uint8Array(bytes), { password });
      await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.();
      return true;
   } catch {
      return false;
   }
};

export type UnlockResult = {
   /** file name → the password that opened it (memory only: hand it to readIncomeDoc's `passwords`, then drop it). */
   passwords: Record<string, string>;
   /** Names of the locked files nothing opened (these still need the ask). */
   stillLocked: string[];
   /** 'standard' when a published rule opened at least one file and none is left locked; null otherwise. */
   unlock: 'standard' | null;
};

/**
 * Try the candidates on every locked PDF in `files` (`isLocked` decides which). Bounded by MAX_TRIES per file
 * (passwordCandidates), all local. Never throws.
 */
export async function unlockLockedPdfs(
   files: ReadonlyArray<{ name: string; bytes: Uint8Array }>,
   isLocked: (f: { name: string; bytes: Uint8Array }) => boolean,
   account: PasswordAccount | null,
   provider: PdfProvider | null = null,
   open: (bytes: Uint8Array, password: string) => Promise<boolean> = opensWith
): Promise<UnlockResult> {
   const passwords: Record<string, string> = {};
   const stillLocked: string[] = [];
   const tries = account ? passwordCandidates(provider, account) : [];
   for (const f of files) {
      if (!isLocked(f)) continue;
      let opened: string | null = null;
      for (const pw of tries) {
         if (await open(f.bytes, pw).catch(() => false)) {
            opened = pw;
            break;
         }
      }
      if (opened) passwords[f.name] = opened;
      else stillLocked.push(f.name);
   }
   return { passwords, stillLocked, unlock: Object.keys(passwords).length && !stillLocked.length ? 'standard' : null };
}

/**
 * After the published rules: the password they typed on /documents (incomeDocPassword.ts) opens what the rules did
 * not. Returns every opened file's password (memory only), whether the typed one opened any, and how many files
 * stay locked. Never throws.
 */
export async function withTypedPassword(
   lockedFiles: ReadonlyArray<{ name: string; bytes: Uint8Array }>,
   standard: Record<string, string>,
   typed: string | null | undefined,
   open: (bytes: Uint8Array, password: string) => Promise<boolean> = opensWith
): Promise<{ passwords: Record<string, string>; typedOpened: boolean; stillLocked: number }> {
   const passwords: Record<string, string> = {};
   let typedOpened = false;
   let stillLocked = 0;
   for (const f of lockedFiles) {
      let pw: string | undefined = standard[f.name];
      if (!pw && typed && (await open(f.bytes, typed).catch(() => false))) {
         pw = typed;
         typedOpened = true;
      }
      if (pw) passwords[f.name] = pw;
      else stillLocked++;
   }
   return { passwords, typedOpened, stillLocked };
}

/**
 * The account facts the rules use: real names only (the ID check's name, else a 2+ word pre-screening name),
 * the sign-in phone + WhatsApp / Viber numbers, and the birthdate from the newest APPROVED ID check only.
 * Null when nothing can be read. Never throws.
 */
export async function loadPasswordAccount(svc: SupabaseClient, userId: string | null | undefined): Promise<PasswordAccount | null> {
   if (!userId) return null;
   try {
      const [{ data: kyc }, { data: ps }, { data: user }, auth, { data: dob }] = await Promise.all([
         svc
            .from('kyc_identities')
            .select('full_name')
            .eq('user_id', userId)
            .not('full_name', 'is', null)
            .order('session_created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
         svc.from('pre_screenings').select('name').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
         svc.from('users').select('whatsapp_number, viber_number').eq('id', userId).maybeSingle(),
         svc.auth.admin.getUserById(userId).then(
            (r) => r.data?.user ?? null,
            () => null
         ),
         svc
            .from('kyc_identities')
            .select('date_of_birth')
            .eq('user_id', userId)
            .ilike('session_status', 'approved')
            .not('date_of_birth', 'is', null)
            .order('session_created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
      ]);
      const u: Record<string, unknown> = { ...((user ?? {}) as Record<string, unknown>), phone: auth?.phone ?? null };
      const kycName = (kyc as { full_name?: string | null } | null)?.full_name;
      const psName = (ps as { name?: string | null } | null)?.name;
      const names = [kycName, psName && psName.trim().split(/\s+/).length >= 2 ? psName : null].filter(
         (n): n is string => typeof n === 'string' && n.trim().length > 1
      );
      const phones = ['phone', 'whatsapp_number', 'viber_number']
         .map((k) => u[k])
         .filter((p): p is string => typeof p === 'string' && p.length > 0);
      return { names, phones, birthdate: (dob as { date_of_birth?: string | null } | null)?.date_of_birth ?? null };
   } catch {
      return null;
   }
}

/** The team line for how a proof-of-income PDF was opened (no password, ever). Pure. */
export const unlockTeamLine = (how: 'standard' | 'typed' | 'failed' | null) =>
   how === 'standard'
      ? '🔒 opened with the standard password'
      : how === 'typed'
        ? '🔒 password typed by borrower'
        : how === 'failed'
          ? '🔒 could not open'
          : null;
