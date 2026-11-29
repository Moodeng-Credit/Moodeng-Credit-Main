import { useEffect, useRef, useState } from 'react';

import posthog from 'posthog-js';

import { isCurrentUserAdmin } from '@/lib/isCurrentUserAdmin';

// Team-only preview of the borrower lessons (/admin/lessons-preview): the static page in
// public/lessons/ shown full-screen, so the team can try it on a phone on the live site.
// The lessons send their analytics events up with postMessage; we pass them on to PostHog
// marked `preview: true`, so team test runs can be filtered out of borrower numbers.

const LESSONS_SRC = '/lessons/before-your-call.html';
const LESSONS_SOURCE = 'moodeng-lessons';
const LESSONS_HOST = 'moodeng-lessons-host';

type Access = 'checking' | 'admin' | 'denied';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export default function LessonsPreviewPage() {
   const iframeRef = useRef<HTMLIFrameElement>(null);
   const [access, setAccess] = useState<Access>('checking');

   // AdminGuard only checks sign-in; the admin_users lookup is what keeps borrowers out (same as the admin panel).
   useEffect(() => {
      let alive = true;
      void isCurrentUserAdmin().then((isAdmin) => {
         if (alive) setAccess(isAdmin ? 'admin' : 'denied');
      });
      return () => {
         alive = false;
      };
   }, []);

   useEffect(() => {
      if (access !== 'admin') return;

      const onMessage = (e: MessageEvent) => {
         if (e.origin !== window.location.origin) return;
         if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;

         const data: unknown = e.data;
         if (!isRecord(data) || data.source !== LESSONS_SOURCE || typeof data.event !== 'string' || !data.event) return;

         try {
            posthog.capture(data.event, { ...(isRecord(data.props) ? data.props : {}), preview: true });
         } catch {
            // analytics must never break the preview
         }
      };

      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
   }, [access]);

   if (access === 'checking') {
      return <main className="min-h-[100dvh] bg-[#120429] p-8 text-xl font-black text-white">Checking admin access...</main>;
   }

   if (access === 'denied') {
      return (
         <main className="min-h-[100dvh] bg-[#120429] p-6">
            <section className="mx-auto max-w-xl rounded-3xl border border-red-900 bg-[#1c0a3a] p-8">
               <p className="text-sm font-black uppercase tracking-wide text-red-400">Lessons preview</p>
               <h1 className="mt-3 text-4xl font-black text-white">You do not have access</h1>
               <p className="mt-3 text-lg text-[#a89bb8]">Only approved Moodeng admins can open this page.</p>
            </section>
         </main>
      );
   }

   return (
      <iframe
         ref={iframeRef}
         src={LESSONS_SRC}
         title="Borrower lessons preview"
         className="block h-[100dvh] w-full border-0"
         // The page hides its version switch unless this (admin-only) page asks for it, so the bare file never shows it.
         onLoad={() => iframeRef.current?.contentWindow?.postMessage({ source: LESSONS_HOST, preview: true }, window.location.origin)}
      />
   );
}
