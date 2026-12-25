import { type JSX, useCallback, useEffect, useMemo, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';

import Loading from '@/components/Loading';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { ID_PATHS } from '@/lib/idTrack';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { takeTelegramCallback } from '@/lib/telegramCallbackStash';
import type { AppDispatch } from '@/store/store';
import { completeTelegramSignIn } from '@/views/indonesia/completeTelegramSignIn';
import { clearIdTrackIntent, hasIdTrackIntent } from '@/views/indonesia/idFlow';

// "Switch account?" in the reader's language. English keeps the Indonesian beside it: people arrive here from the
// Indonesian bot. Each line is [before the account name, after it].
const SWITCH_COPY: Record<LocaleCode, { title: string; lines: Array<[string, string]>; go: string; cancel: string }> = {
   en: {
      title: 'Ganti akun? · Switch account?',
      lines: [
         ['Kamu sedang masuk dengan akun lain. Lanjut akan keluar dan masuk sebagai ', '.'],
         ['You’re signed in to another account here. Continuing signs you in as ', ' instead.']
      ],
      go: 'Lanjut · Continue',
      cancel: 'Batal · Cancel'
   },
   fil: {
      title: 'Lumipat ng account?',
      lines: [['Naka-sign in ka sa ibang account dito. Kapag nagpatuloy ka, masa-sign in ka bilang ', '.']],
      go: 'Magpatuloy',
      cancel: 'Cancel'
   },
   id: {
      title: 'Ganti akun?',
      lines: [['Kamu sedang masuk dengan akun lain. Kalau lanjut, kamu akan keluar dan masuk sebagai ', '.']],
      go: 'Lanjut',
      cancel: 'Batal'
   },
   th: {
      title: 'เปลี่ยนบัญชีไหม?',
      lines: [['ที่นี่คุณเข้าสู่ระบบด้วยบัญชีอื่นอยู่ หากดำเนินการต่อ คุณจะเข้าสู่ระบบด้วยบัญชี ', ' แทน']],
      go: 'ดำเนินการต่อ',
      cancel: 'ยกเลิก'
   },
   vi: {
      title: 'Chuyển tài khoản?',
      lines: [['Bạn đang đăng nhập bằng một tài khoản khác ở đây. Nếu tiếp tục, bạn sẽ chuyển sang tài khoản ', '.']],
      go: 'Tiếp tục',
      cancel: 'Hủy'
   }
};

export default function TelegramCallbackPage(): JSX.Element {
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const queryClient = useQueryClient();
   const [error, setError] = useState<string | null>(null);
   // Read once on arrival: every failure below clears the intent (so a stale /id tap can't turn a
   // later, unrelated Telegram sign-in into an Indonesia sign-up), but the error screen still needs it.
   const fromId = useMemo(() => hasIdTrackIntent(), []);

   const [pendingSwitch, setPendingSwitch] = useState<{
      session: { access_token: string; refresh_token: string };
      idIntent: boolean;
      next: string | null;
      username: string;
   } | null>(null);

   const finish = useCallback(
      async (session: { access_token: string; refresh_token: string }, idIntent: boolean, next: string | null) => {
         const result = await completeTelegramSignIn({ session, idIntent, dispatch, queryClient, next });
         if ('error' in result) {
            clearIdTrackIntent();
            setError(result.error);
            return;
         }
         navigate(result.path, { replace: true });
      },
      [dispatch, queryClient, navigate]
   );

   useEffect(() => {
      const fail = (message: string) => {
         clearIdTrackIntent();
         setError(message);
      };
      const run = async () => {
         const stashed = takeTelegramCallback();
         let params: Record<string, string> = Object.fromEntries(new URLSearchParams(stashed.search));

         // Telegram's OAuth redirect can return the signed payload either as query
         // params (?id=…&hash=…) or as a `#tgAuthResult=<base64 JSON>` fragment,
         // depending on the flow. Handle both so the plain-redirect tile works.
         if (!params.hash && stashed.hash) {
            const match = stashed.hash.match(/tgAuthResult=([^&]+)/);
            if (match) {
               try {
                  const b64 = decodeURIComponent(match[1]).replace(/-/g, '+').replace(/_/g, '/');
                  const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
                  const decoded = JSON.parse(atob(padded)) as Record<string, unknown>;
                  params = Object.fromEntries(Object.entries(decoded).map(([key, value]) => [key, String(value)]));
               } catch {
                  // fall through to the missing-hash error below
               }
            }
         }

         if (!params.hash) {
            fail('Missing Telegram auth data. Please try again.');
            return;
         }

         const supabase = getSupabaseBrowserClient();

         // `next` and `track` are ours (bot buttons), not part of Telegram's signed data.
         // track=id: the bot's "Mulai daftar" button for someone who came in through WhatsApp
         // (_shared/idWaBridge.ts) — they join the Indonesia track, same as tapping the button on /id.
         const { next: nextParam, track: trackParam, ...authData } = params;
         const { data, error: fnError } = await supabase.functions.invoke('telegram-login', {
            body: { authData }
         });

         if (fnError) {
            fail(fnError.message || 'Telegram login failed.');
            return;
         }
         if (data?.error) {
            fail(data.error as string);
            return;
         }

         const idIntent = hasIdTrackIntent() || trackParam === 'id';
         clearIdTrackIntent();
         const next = nextParam ?? new URLSearchParams(window.location.search).get('next');
         // Already signed in as someone else here? Ask before switching accounts (someone could send a
         // link that signs this browser into THEIR account).
         const { data: current } = await supabase.auth.getSession();
         const incomingId = (data.session as { user?: { id?: string } }).user?.id;
         if (current.session && incomingId && current.session.user.id !== incomingId) {
            setPendingSwitch({ session: data.session, idIntent, next, username: params.username ?? params.first_name ?? '' });
            return;
         }
         await finish(data.session, idIntent, next);
      };

      run().catch((err: unknown) => {
         fail(err instanceof Error ? err.message : 'Unexpected error during Telegram login.');
      });
   }, [navigate, dispatch, queryClient, finish]);

   if (pendingSwitch) {
      const copy = SWITCH_COPY[locale] ?? SWITCH_COPY.en;
      const who = pendingSwitch.username ? `@${pendingSwitch.username}` : 'Telegram';
      return (
         <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center" data-i18n-skip="">
            <p className="text-lg font-semibold">{copy.title}</p>
            <p className="text-sm text-gray-600">
               {copy.lines.map(([before, after]) => (
                  <span className="block" key={before}>
                     {before}
                     {who}
                     {after}
                  </span>
               ))}
            </p>
            <div className="flex gap-3">
               <button
                  type="button"
                  className="rounded-xl bg-[#6010D2] px-4 py-2 text-sm font-semibold text-white"
                  onClick={() => {
                     const p = pendingSwitch;
                     setPendingSwitch(null);
                     void finish(p.session, p.idIntent, p.next);
                  }}
               >
                  {copy.go}
               </button>
               <button
                  type="button"
                  className="rounded-xl border px-4 py-2 text-sm font-semibold"
                  onClick={() => navigate('/dashboard', { replace: true })}
               >
                  {copy.cancel}
               </button>
            </div>
         </div>
      );
   }

   if (error) {
      // From /id: back to the Indonesian page (it has the Telegram button again), in Bahasa.
      return (
         <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
            <p className="text-lg font-semibold text-red-600">{fromId ? 'Login Telegram gagal' : 'Telegram login failed'}</p>
            <p className="text-sm text-gray-600">{error}</p>
            <a href={fromId ? ID_PATHS.landing : '/sign-in'} className="text-sm font-medium text-[#6010D2] underline">
               {fromId ? 'Coba lagi' : 'Back to sign in'}
            </a>
         </div>
      );
   }

   return <Loading />;
}
