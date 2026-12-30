// Not the same Messenger message again to somebody who has said nothing since (George, 2026-12-30: "so we don't constantly
// flood them with the same message over and over again"). The rule and the switch messenger_no_repeat (off | watch | on) are in
// the database: public.messenger_same_claim, migration 20261230110000_messenger_no_repeat.sql.
//
// Asked in the two places every message goes through: messengerOwnOnly.ts ownOnlySendWith (text and cards) and
// metaMessenger.ts sendUtilityTemplate. A message says what a repeat of it means:
//   answers      it answers something they did. Messenger does not see what they do on the website (a new photo of a paper, a
//                booking, a cash-out), so these are never held back.
//   byTeam       a person of the team pressed or typed it: never held back.
//   sameIsNoise  the second one is only noise: held back as soon as the switch is on 'watch'.
//   (nothing)    held back only with the switch on 'on'; with 'watch' it goes out and the log says it was a repeat.
//
// sayOnce.ts is something else: one KIND of message once in so many hours, whatever its words. Both can apply.
// The words are never saved and never logged; only a fingerprint and the label are saved. The check failing = the message goes out.

// deno-lint-ignore no-explicit-any
type Svc = any;

/** On the message, next to its text. `label`: a short name of the sender, for the record and the log line. */
export type SameFlags = { answers?: boolean; byTeam?: boolean; sameIsNoise?: boolean; label?: string };
type Button = { title: string; url: string };
export type SameContent = SameFlags & {
   text?: string;
   card?: { title: string; button: Button; moreButtons?: Button[] };
   humanAgent?: boolean;
   /** An approved template and its values. */
   name?: string;
   params?: string[];
};
export type SameKind = 'answers' | 'team' | 'noise' | 'auto';

/** What a repeat of this message means. `humanAgent` is only ever set for words a person typed or pressed. Pure. */
export const kindOf = (c: SameContent): SameKind => (c.byTeam || c.humanAgent ? 'team' : c.answers ? 'answers' : c.sameIsNoise ? 'noise' : 'auto');

const tidy = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
/** The fingerprint. Links count: the same words with another link are another message. */
export const hashOf = async (c: SameContent): Promise<string> => {
   const buttons = c.card ? [c.card.button, ...(c.card.moreButtons ?? [])].map((b) => [tidy(b.title), b.url.trim()]) : [];
   const parts = c.name ? ['template', c.name, (c.params ?? []).map(tidy)] : ['message', tidy(c.text), tidy(c.card?.title), buttons];
   const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)));
   return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** A slow database must not hold a message up. */
const WAIT_MS = 3_000;
const soon = async <T>(work: PromiseLike<T>): Promise<T> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      return await Promise.race([work, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('took too long')), WAIT_MS)))]);
   } finally {
      clearTimeout(timer);
   }
};

/** 'same' = do not send it. Anything we could not find out = 'send'. Never throws. */
export const claimSame = async (svc: Svc, person: string, content: SameContent): Promise<'send' | 'same'> => {
   try {
      const kind = kindOf(content);
      const hash = await hashOf(content);
      const { data, error } = await soon<{ data: unknown; error: { code?: string } | null }>(
         svc.rpc('messenger_same_claim', { p_person: person, p_hash: hash, p_kind: kind, p_label: content.label ?? null })
      );
      if (error) {
         console.warn(`[same message] not checked (${error.code ?? 'error'}): sent`);
         return 'send';
      }
      if (data === 'same' || data === 'send_same')
         console.log(`[same message] ${person.slice(0, 4)}… kind=${kind} from=${content.label ?? '?'} ${data === 'same' ? 'held back' : 'a repeat, sent'}`);
      return data === 'same' ? 'same' : 'send';
   } catch {
      console.warn('[same message] not checked: sent');
      return 'send';
   }
};

/** Facebook said no and nothing went out: the next one is not a repeat of it. Never throws. */
export const releaseSame = async (svc: Svc, person: string, content: SameContent): Promise<void> => {
   try {
      const { error } = await svc.rpc('messenger_same_release', { p_person: person, p_hash: await hashOf(content) });
      if (error) console.warn(`[same message] not released (${error.code ?? 'error'})`);
   } catch {
      console.warn('[same message] not released');
   }
};
