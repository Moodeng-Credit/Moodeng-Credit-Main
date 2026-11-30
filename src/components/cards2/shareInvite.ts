import type { Cards2Copy } from '@/components/cards2/copy';
import { drawShareCardImage } from '@/components/cards2/shareCardImage';

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

/**
 * "Share my link" (D1): the device share sheet with the invite message and link, plus the D2 picture where the
 * phone can share files. No share sheet: the link is copied ("Copied"). Closing the sheet is not an error.
 */
export async function shareInvite({
   copy,
   code,
   link,
   caption,
   draw = drawShareCardImage
}: {
   copy: Cards2Copy;
   code: string;
   link: string;
   caption: string;
   /** Test seam: draws the D2 picture. */
   draw?: (copy: Cards2Copy, code: string) => Promise<Blob>;
}): Promise<ShareOutcome> {
   const nav = typeof navigator === 'undefined' ? null : navigator;
   if (nav && typeof nav.share === 'function') {
      let files: File[] | undefined;
      try {
         const blob = await draw(copy, code);
         const file = new File([blob], 'moodeng.png', { type: 'image/png' });
         if (nav.canShare?.({ files: [file] })) files = [file];
      } catch {
         // No picture on this phone: the message and link alone.
      }
      try {
         await nav.share(files ? { files, text: caption } : { text: caption, url: link });
         return 'shared';
      } catch (error) {
         if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
         // A share sheet that refuses (some in-app browsers): fall through to copying.
      }
   }
   try {
      await nav?.clipboard?.writeText(link);
      return nav?.clipboard ? 'copied' : 'failed';
   } catch {
      return 'failed';
   }
}
