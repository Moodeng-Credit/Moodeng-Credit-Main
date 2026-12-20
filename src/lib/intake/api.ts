// Income questions: the calls the screens make. Answers are saved card by card (pre_screening_intake_save,
// migration 20261129200000); an upload is read by the AI through check-loan-input (kind
// prescreen_intake_read, supabase/functions/_shared/intakeRead.ts).
import type { CardId, IntakeRead, UploadFile } from '@/lib/intake/cards';
import { type IntakeUploadCard, intakeUploadPath } from '@/lib/intake/ui';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** How long the "Not yet" screen waits for "Remind me later" to be stored before it moves on anyway. */
export const REMIND_TIMEOUT_MS = 4000;

/**
 * "Remind me later" on the "Not yet" screen: stores a reminder date 30 days out on their pre-screening
 * (pre_screening_remind_later, migration 20261130140000). The reminder is ONE Messenger message from the
 * hourly job; Messenger only delivers it if they wrote to the Page in the 24 hours before, so most people
 * get nothing and the team is told instead. Never throws; resolves false when it could not be stored.
 */
export const requestIntakeReminder = async (token: string | null | undefined): Promise<boolean> => {
   if (!token) return false;
   try {
      const call = Promise.resolve(getSupabaseBrowserClient().rpc('pre_screening_remind_later' as never, { p_token: token } as never)).then(
         ({ data, error }) => !error && (data as { status?: unknown } | null)?.status === 'saved'
      );
      const timeout = new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), REMIND_TIMEOUT_MS));
      return await Promise.race([call, timeout]);
   } catch {
      return false;
   }
};

/**
 * EVIDENCE (switch evidence_signup): one evidence card's answer, saved to the evidence record (public.evidence_signup_save,
 * migration 20261207120000; the server checks the switch, the key and the value). Fire and forget with one retry.
 */
export const saveEvidence = (key: string, value: Record<string, unknown>) => {
   const send = () => getSupabaseBrowserClient().rpc('evidence_signup_save' as never, { p_key: key, p_value: value } as never);
   void Promise.resolve(send())
      .then(({ error }) => {
         if (error) window.setTimeout(() => void send(), 3000);
      })
      .catch(() => window.setTimeout(() => void send(), 3000));
};

/**
 * EVIDENCE business branch (switch evidence_business): one business card's answer (public.evidence_business_save,
 * migration 20261207160000; the server checks both switches, the key and the value). Fire and forget with one retry.
 */
export const saveBusiness = (key: string, value: Record<string, unknown>) => {
   const send = () => getSupabaseBrowserClient().rpc('evidence_business_save' as never, { p_key: key, p_value: value } as never);
   void Promise.resolve(send())
      .then(({ error }) => {
         if (error) window.setTimeout(() => void send(), 3000);
      })
      .catch(() => window.setTimeout(() => void send(), 3000));
};

/**
 * EVIDENCE apps recording (switch evidence_apps_recording): "Show us in your call" (public.evidence_apps_save, migration
 * 20261207180000; the server checks both switches, the key and the value). Fire and forget with one retry.
 */
export const saveApps = (key: string, value: Record<string, unknown>) => {
   const send = () => getSupabaseBrowserClient().rpc('evidence_apps_save' as never, { p_key: key, p_value: value } as never);
   void Promise.resolve(send())
      .then(({ error }) => {
         if (error) window.setTimeout(() => void send(), 3000);
      })
      .catch(() => window.setTimeout(() => void send(), 3000));
};

/**
 * EVIDENCE (switch evidence_signup): one read-then-ask answer (public.evidence_signup_answer, migration 20261207150000).
 * Only the ask id, the option id, their own words for "Something else" and the amount each payday for a lump loan:
 * the server copies the amount, date and name from its own saved read. Fire and forget with one retry.
 */
export const saveFollowup = (askId: string, option: string, text: string | null, amount: number | null) => {
   const send = () =>
      getSupabaseBrowserClient().rpc(
         'evidence_signup_answer' as never,
         { p_ask_id: askId, p_option: option, p_text: text, p_amount: amount } as never
      );
   void Promise.resolve(send())
      .then(({ error }) => {
         if (error) window.setTimeout(() => void send(), 3000);
      })
      .catch(() => window.setTimeout(() => void send(), 3000));
};

// The evidence card answers are not in the saved answers (the server never sees them): this phone keeps them by link,
// so a reload does not ask them again. Storage can be missing or throw: then they are asked again (saved again).
const EVIDENCE_CACHE = 'moodeng.intakeEvidence.';
export const readEvidenceCache = (token: string | null | undefined): Record<string, unknown> => {
   if (!token) return {};
   try {
      const raw = window.localStorage.getItem(EVIDENCE_CACHE + token);
      const v = raw ? (JSON.parse(raw) as unknown) : null;
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
   } catch {
      return {};
   }
};
export const writeEvidenceCache = (token: string | null | undefined, answers: Record<string, unknown>) => {
   if (!token) return;
   try {
      window.localStorage.setItem(EVIDENCE_CACHE + token, JSON.stringify(answers));
   } catch {
      // ignore: they are asked again on the next visit
   }
};

/** How long the phone waits for the AI read before going on without it. */
export const READ_TIMEOUT_MS = 20_000;

/** Saves one card's answer (null clears it). Fire and forget with one retry; the server keeps the latest. */
export const saveIntakeCard = (token: string, card: CardId, value: unknown) => {
   const send = () => getSupabaseBrowserClient().rpc('pre_screening_intake_save', { p_token: token, p_card: card, p_value: value ?? null });
   void Promise.resolve(send())
      .then(({ error }) => {
         if (error) window.setTimeout(() => void send(), 3000);
      })
      .catch(() => window.setTimeout(() => void send(), 3000));
};

/**
 * SIGN-UP PAYROLL PATH (review P9): one answer saved and waited for, so a refused save is never dropped silently. True
 * once saved; false when the server refused it ("bad_value": no second try, it would be refused again) or the second
 * try 1.5 s later also failed (each try waits at most 8 s). The phone then stays on the card ("That didn't save. Try again.").
 */
export const SURE_SAVE_MS = 8_000;
export const saveIntakeCardSure = async (token: string, card: CardId, value: unknown): Promise<boolean> => {
   const send = async (): Promise<'saved' | 'refused' | 'failed'> => {
      try {
         // Review R12: 'busy' = the flood guard skipped the save (nothing written): tried again, never "saved".
         const call = Promise.resolve(getSupabaseBrowserClient().rpc('pre_screening_intake_save', { p_token: token, p_card: card, p_value: value ?? null })).then(
            ({ data, error }) =>
               (error ? (/bad_value|bad_card/.test(String(error.message)) ? 'refused' : 'failed') : (data as { status?: string } | null)?.status === 'busy' ? 'failed' : 'saved') as
                  | 'saved'
                  | 'refused'
                  | 'failed'
         );
         // A save with no answer in 8 s counts as failed: the card never waits forever on a bad connection.
         const late = new Promise<'failed'>((resolve) => window.setTimeout(() => resolve('failed'), SURE_SAVE_MS));
         return await Promise.race([call, late]);
      } catch {
         return 'failed';
      }
   };
   const first = await send();
   if (first !== 'failed') return first === 'saved';
   await new Promise((resolve) => window.setTimeout(resolve, 1500));
   return (await send()) === 'saved';
};

/**
 * Several answers that must arrive in this order (the job card's company before the pay card that names it: the save
 * refuses a pay card whose sender is not the saved company). Each is sent once its turn comes; a refused or failed one
 * is sent again after 3 s (as saveIntakeCard), then the next one goes.
 */
export const saveIntakeCardsInOrder = (token: string, list: ReadonlyArray<readonly [CardId, unknown]>) => {
   const sendOne = async (card: CardId, value: unknown) => {
      const send = () => getSupabaseBrowserClient().rpc('pre_screening_intake_save', { p_token: token, p_card: card, p_value: value ?? null });
      const { error } = await Promise.resolve(send()).catch(() => ({ error: true }));
      if (error) {
         await new Promise((resolve) => window.setTimeout(resolve, 3000));
         await Promise.resolve(send()).catch(() => null);
      }
   };
   void (async () => {
      for (const [card, value] of list) await sendOne(card, value);
   })();
};

/** Uploads the picked files for one card into this link's folder. Null when any upload failed. */
export const uploadIntakeFiles = async (token: string, card: IntakeUploadCard, files: File[]): Promise<UploadFile[] | null> => {
   const storage = getSupabaseBrowserClient().storage.from('pre-screenings');
   const out: UploadFile[] = [];
   for (const file of files) {
      const path = intakeUploadPath(token, card, file.type, crypto.randomUUID());
      const { error } = await storage.upload(path, file, { contentType: file.type, upsert: false });
      if (error) return null;
      out.push({ path, name: file.name.slice(0, 200), mime: file.type, size: file.size });
   }
   return out;
};

const noRead = (path: string, status: IntakeRead['status']): IntakeRead => ({
   path,
   status,
   readable: false,
   doc_type: null,
   monthly_php: null,
   period_days: null,
   currency: null,
   warnings: []
});

/**
 * The AI read of one card's files. Waits at most 20 s (or `waitMs`: the apps recording waits longer, a video read
 * takes longer); slow or broken → a "timeout" / "failed" read, so the questions go on with what they said (the server
 * keeps waiting and saves the read if it arrives).
 */
export const readIntakeCard = async (
   token: string,
   card: IntakeUploadCard,
   files: UploadFile[],
   waitMs = READ_TIMEOUT_MS
): Promise<IntakeRead> => {
   const path = files[0]?.path ?? '';
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: { kind: 'prescreen_intake_read', token, card, paths: files.map((f) => f.path) }
      });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), waitMs));
      const result = (await Promise.race([call, timeout])) as { data?: { ok?: boolean; read?: IntakeRead } | null; error?: unknown } | null;
      if (!result) return noRead(path, 'timeout');
      const read = result.data?.read;
      return !result.error && result.data?.ok && read && read.path === path ? read : noRead(path, 'failed');
   } catch {
      return noRead(path, 'failed');
   }
};

/**
 * Every card answered: what the page needs to go on, from the answers alone (no tier, no amount): "Not yet"
 * ends before the medical question; anything else goes on. The end itself (first limit or "a person will look")
 * is worked out on the server: fetchIntakeEnd.
 */
export type IntakeFinish = { notYet: boolean; notYetReason: string | null };

/** What the end screen shows, from the server (check-loan-input kind prescreen_intake_end, _shared/intakePlacement.ts). */
export type IntakeEndView = { outcome: 'result' | 'held' | 'not_yet'; start: number | null; notYetReason: string | null };
/** How long the end screen waits for it before showing the neutral "a person will look" ending. */
export const END_TIMEOUT_MS = 8000;
/** The neutral ending: used whenever the server's answer is missing, slow or odd (never a made-up amount). */
export const HELD_VIEW: IntakeEndView = { outcome: 'held', start: null, notYetReason: null };

/** The end screen's view from the server. Never throws; anything wrong (or slow) is the neutral HELD_VIEW. */
export const fetchIntakeEnd = async (token: string | null | undefined): Promise<IntakeEndView> => {
   if (!token) return HELD_VIEW;
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', { body: { kind: 'prescreen_intake_end', token } });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), END_TIMEOUT_MS));
      const result = (await Promise.race([call, timeout])) as {
         data?: ({ ok?: boolean } & Partial<IntakeEndView>) | null;
         error?: unknown;
      } | null;
      const v = result && !result.error && result.data?.ok ? result.data : null;
      if (!v || (v.outcome !== 'result' && v.outcome !== 'held' && v.outcome !== 'not_yet')) return HELD_VIEW;
      if (v.outcome === 'result') {
         // A first limit is shown only when the server gives a real one.
         return typeof v.start === 'number' && v.start > 0 && v.start <= 50
            ? { outcome: 'result', start: v.start, notYetReason: null }
            : HELD_VIEW;
      }
      return { outcome: v.outcome, start: null, notYetReason: typeof v.notYetReason === 'string' ? v.notYetReason : null };
   } catch {
      return HELD_VIEW;
   }
};
