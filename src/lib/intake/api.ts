// Income questions: the calls the screens make. Answers are saved card by card (pre_screening_intake_save,
// migration 20261129200000); an upload is read by the AI through check-loan-input (kind
// prescreen_intake_read, supabase/functions/_shared/intakeRead.ts).
import type { CardId, IntakeRead, UploadFile } from '@/lib/intake/cards';
import { intakeUploadPath } from '@/lib/intake/ui';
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

/** Uploads the picked files for one card into this link's folder. Null when any upload failed. */
export const uploadIntakeFiles = async (
   token: string,
   card: 'proof' | 'bill' | 'gcash' | 'extra',
   files: File[]
): Promise<UploadFile[] | null> => {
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
 * The AI read of one card's files. Waits at most 20 s; slow or broken → a "timeout" / "failed" read, so the
 * questions go on with what they said (the server keeps waiting and saves the read if it arrives).
 */
export const readIntakeCard = async (
   token: string,
   card: 'proof' | 'bill' | 'gcash' | 'extra',
   files: UploadFile[]
): Promise<IntakeRead> => {
   const path = files[0]?.path ?? '';
   try {
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: { kind: 'prescreen_intake_read', token, card, paths: files.map((f) => f.path) }
      });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), READ_TIMEOUT_MS));
      const result = (await Promise.race([call, timeout])) as { data?: { ok?: boolean; read?: IntakeRead } | null; error?: unknown } | null;
      if (!result) return noRead(path, 'timeout');
      const read = result.data?.read;
      return !result.error && result.data?.ok && read && read.path === path ? read : noRead(path, 'failed');
   } catch {
      return noRead(path, 'failed');
   }
};
