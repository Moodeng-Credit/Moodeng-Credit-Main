/**
 * Copies text: the clipboard API first, then a hidden textarea (in-app browsers such as Messenger often block the
 * API). False when both fail.
 */
/** The old way to copy (a hidden text box). It must run inside the tap itself, so it is tried first. */
function copyWithTextBox(text: string): boolean {
   try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      // Outside the page wrapper: mask it for session replays too.
      area.className = 'ph-no-capture';
      area.setAttribute('data-clarity-mask', 'true');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.focus();
      area.select();
      // iOS often selects nothing with select() alone.
      area.setSelectionRange(0, text.length);
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      area.remove();
      return ok;
   } catch {
      return false;
   }
}

export async function copyText(text: string): Promise<boolean> {
   // In-app browsers (Messenger, Facebook) often refuse the clipboard API, and by the time it refuses the tap
   // no longer counts. So the text-box way goes first, while the tap is still live.
   if (copyWithTextBox(text)) return true;
   try {
      if (navigator.clipboard?.writeText) {
         await navigator.clipboard.writeText(text);
         return true;
      }
   } catch {
      // Both ways failed: the caller tells her to press and hold the text.
   }
   return false;
}
