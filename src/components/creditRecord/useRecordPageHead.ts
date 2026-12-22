import { useEffect } from 'react';

const FONT_LINK_ID = 'credit-record-fonts';
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Figtree:wght@400..900&family=Gabarito:wght@800&display=swap';

/**
 * The record page's own <head>: never indexed, sends no referrer (the link's code stays out of other sites'
 * logs), its own title and its two typefaces. Everything is put back when the page is left.
 * vercel.json sends the same two rules as headers for /r/<code>.
 * `typefaces: false` = a page in the app's own typeface (the company page), so nothing is loaded for it.
 */
export function useRecordPageHead(title = 'Credit record | Moodeng Credit', { typefaces = true }: { typefaces?: boolean } = {}) {
   useEffect(() => {
      const previousTitle = document.title;
      document.title = title;

      const setMeta = (name: string, content: string) => {
         const existing = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
         if (existing) {
            const previous = existing.getAttribute('content');
            existing.setAttribute('content', content);
            return () => (previous === null ? existing.removeAttribute('content') : existing.setAttribute('content', previous));
         }
         const made = document.createElement('meta');
         made.name = name;
         made.content = content;
         document.head.appendChild(made);
         return () => made.remove();
      };
      const restoreRobots = setMeta('robots', 'noindex, nofollow, noarchive');
      const restoreReferrer = setMeta('referrer', 'no-referrer');

      if (typefaces && !document.getElementById(FONT_LINK_ID)) {
         const link = document.createElement('link');
         link.id = FONT_LINK_ID;
         link.rel = 'stylesheet';
         link.href = FONT_HREF;
         link.referrerPolicy = 'no-referrer';
         document.head.appendChild(link);
      }

      return () => {
         document.title = previousTitle;
         restoreRobots();
         restoreReferrer();
      };
   }, [title, typefaces]);
}
