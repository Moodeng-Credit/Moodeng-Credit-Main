import { type RefObject, useEffect, useRef } from 'react';

import { LESSONS_SOURCE } from '@/lib/callLesson';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The lesson page (public/lessons/before-your-call.html) sends its analytics events up with postMessage
 * ({source: 'moodeng-lessons', event, props}). Only messages from this page's own origin AND from this iframe are
 * passed on. Used by the admin preview and the borrower's lesson step / page.
 */
export function useLessonEvents(
   iframeRef: RefObject<HTMLIFrameElement | null>,
   onEvent: (event: string, props: Record<string, unknown>) => void,
   enabled = true
) {
   const handler = useRef(onEvent);
   handler.current = onEvent;

   useEffect(() => {
      if (!enabled) return;
      const onMessage = (e: MessageEvent) => {
         if (e.origin !== window.location.origin) return;
         if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
         const data: unknown = e.data;
         if (!isRecord(data) || data.source !== LESSONS_SOURCE || typeof data.event !== 'string' || !data.event) return;
         handler.current(data.event, isRecord(data.props) ? data.props : {});
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
   }, [enabled, iframeRef]);
}
