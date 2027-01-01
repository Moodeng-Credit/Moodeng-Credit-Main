// Sharing her picture: the phone's own share sheet with the picture and the words. Without one (some browsers inside other apps)
// the picture is saved and the link copied. As in components/cards2/shareInvite.ts: closing the sheet is not an error.
const FILE = 'moodeng.png';

/** 'saved' = no share sheet: the picture was saved and the link copied; 'copied' = only the link; 'failed' = nothing worked. */
export type PosterOutcome = 'shared' | 'saved' | 'copied' | 'cancelled' | 'failed';

/** Hands the picture to the phone as a download (or opens it, where downloads open). */
export const savePicture = (blob: Blob): boolean => {
   try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = FILE;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return true;
   } catch {
      return false;
   }
};

const copyLink = async (link: string): Promise<boolean> => {
   try {
      if (!navigator.clipboard) return false;
      await navigator.clipboard.writeText(link);
      return true;
   } catch {
      return false;
   }
};

export async function sharePoster({
   picture,
   caption,
   link
}: {
   /** Drawn before the tap; null = this phone could not draw it. */
   picture: Promise<Blob> | null;
   caption: string;
   link: string;
}): Promise<PosterOutcome> {
   const blob = picture ? await picture.catch(() => null) : null;
   if (typeof navigator.share === 'function') {
      const file = blob ? new File([blob], FILE, { type: 'image/png' }) : null;
      const files = file && navigator.canShare?.({ files: [file] }) ? [file] : undefined;
      try {
         await navigator.share(files ? { files, text: caption } : { text: caption });
         return 'shared';
      } catch (error) {
         if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
         // A share sheet that refuses: on to saving and copying.
      }
   }
   const copied = await copyLink(link);
   const saved = blob ? savePicture(blob) : false;
   return saved && copied ? 'saved' : copied ? 'copied' : 'failed';
}
