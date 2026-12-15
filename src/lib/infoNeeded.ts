import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// What a borrower still has to send, for their own screens: the items on their open proof link and the password of
// a locked PDF (my_info_needed, migration 20261216090000). Shown by InfoNeeded on their request, home and /proof.

export type InfoNeeded = {
   /** Their request that waits off the board for this. */
   amount: number | null;
   token: string | null;
   items: Array<{ label: string; hint: string | null }>;
   /** triesLeft 0 = no password tries left: ask for screenshots instead. */
   locked: { doc: string; files: string[]; triesLeft: number } | null;
};

/** The server's answer, or null when it can't be read. Pure. */
export function parseInfoNeeded(raw: unknown): InfoNeeded | null {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const r = raw as Record<string, unknown>;
   const amount = r.amount == null ? Number.NaN : Number(r.amount);
   const token = typeof r.token === 'string' && r.token ? r.token : null;
   const locked = r.locked && typeof r.locked === 'object' ? (r.locked as { doc?: unknown; files?: unknown; tries_left?: unknown }) : null;
   const items = (Array.isArray(r.items) ? r.items : []).flatMap((item: unknown) => {
      const i = (item ?? {}) as { label?: unknown; hint?: unknown };
      return typeof i.label === 'string' && i.label.trim()
         ? [{ label: i.label.trim(), hint: typeof i.hint === 'string' && i.hint.trim() ? i.hint.trim() : null }]
         : [];
   });
   return {
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      token,
      items: token ? items : [],
      locked:
         typeof locked?.doc === 'string' && locked.doc
            ? {
                 doc: locked.doc,
                 files: (Array.isArray(locked.files) ? locked.files : []).filter((f): f is string => typeof f === 'string' && f !== ''),
                 triesLeft: typeof locked.tries_left === 'number' ? locked.tries_left : 5
              }
            : null
   };
}

/** How many separate things we still need from them. Pure. */
export const infoNeededCount = (info: InfoNeeded | null | undefined): number => (info ? info.items.length + (info.locked ? 1 : 0) : 0);

/** One read: who is signed in (null = nobody), and what we need from them (null = it couldn't be read). */
export type InfoNeededRead = { user: string | null; info: InfoNeeded | null };

/** For the signed-in borrower. Never throws; undefined = we couldn't even tell who is signed in. */
export async function fetchInfoNeeded(): Promise<InfoNeededRead | undefined> {
   let user: string | null = null;
   try {
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase.auth.getSession();
      user = auth.session?.user.id ?? null;
      if (!user) return { user: null, info: null };
      const { data, error } = await supabase.rpc('my_info_needed' as never);
      return { user, info: error ? null : parseInfoNeeded(data) };
   } catch {
      return user ? { user, info: null } : undefined;
   }
}

export type InfoNeededState = {
   /** undefined = still asking; null = signed out or couldn't tell. */
   info: InfoNeeded | null | undefined;
   user: string | null;
   /** The password just opened their PDF. */
   pdfOpened: boolean;
};

/** What the screen shows after a read. A failed read keeps it (they may be typing), unless someone else signed in. Pure. */
export function afterRead(before: InfoNeededState, read: InfoNeededRead | undefined): InfoNeededState {
   if (!read) return { ...before, info: before.info ?? null };
   const same = read.user !== null && read.user === before.user;
   const info = read.info ?? (same ? (before.info ?? null) : null);
   return { info, user: read.user, pdfOpened: same && before.pdfOpened && !read.info?.locked };
}

export const INFO_NEEDED_COPY = {
   en: {
      title: (n: number) => (n === 1 ? 'We need 1 thing from you' : `We need ${n} things from you`),
      waiting: (amount: number | null) => (amount ? `Your $${amount} request waits until you send this.` : ''),
      send: 'Send',
      locked: 'Your PDF password',
      lockedHint: (file: string | null) =>
         file ? `${file} is locked. Type its password and we’ll open it.` : 'Your PDF is locked. Type its password and we’ll open it.',
      placeholder: 'PDF password',
      open: 'Open my PDF',
      opening: 'Opening…',
      wrong: (left: number) =>
         left > 0 ? `That didn’t open it. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'That didn’t open it. Send screenshots instead.',
      failed: 'We couldn’t check it. Please try again.',
      opened: 'Opened. We’re reading it now.',
      privacy: 'Used once to open this file. We never save it.',
      instead: 'Send screenshots instead',
      shots: 'Screenshots of your bank or wallet history',
      shotsHint: 'Your PDF didn’t open. Show your name, the dates and the amounts.',
      sendShots: 'Send screenshots'
   },
   // FIL: native check
   fil: {
      title: (n: number) => (n === 1 ? 'May 1 bagay kaming kailangan sa iyo' : `May ${n} bagay kaming kailangan sa iyo`),
      waiting: (amount: number | null) => (amount ? `Naghihintay ang $${amount} request mo hanggang ma-send mo ito.` : ''),
      send: 'I-send',
      locked: 'Password ng PDF mo',
      lockedHint: (file: string | null) =>
         file
            ? `Naka-lock ang ${file}. I-type ang password para mabuksan namin.`
            : 'Naka-lock ang PDF mo. I-type ang password para mabuksan namin.',
      placeholder: 'Password ng PDF',
      open: 'Buksan ang PDF ko',
      opening: 'Binubuksan…',
      wrong: (left: number) =>
         left > 0 ? `Hindi nabuksan. ${left} subok pa ang natitira.` : 'Hindi nabuksan. Screenshots na lang ang i-send.',
      failed: 'Hindi namin ma-check. Subukan ulit.',
      opened: 'Nabuksan na. Binabasa na namin.',
      privacy: 'Isang beses lang gagamitin para buksan ang file. Hindi namin ito sine-save.',
      instead: 'Screenshots na lang ang i-send',
      shots: 'Screenshots ng bank o wallet history mo',
      shotsHint: 'Hindi nabuksan ang PDF mo. Ipakita ang pangalan mo, mga petsa at halaga.',
      sendShots: 'I-send ang screenshots'
   }
} as const;
export type InfoNeededLanguage = keyof typeof INFO_NEEDED_COPY;
