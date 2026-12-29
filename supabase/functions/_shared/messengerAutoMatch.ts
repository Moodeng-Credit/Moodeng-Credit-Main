// Recognise a borrower whose Facebook reached our Page WITHOUT their code.
//
// Meta doesn't guarantee the m.me ref arrives: it only rides along if a first-time chatter taps
// "Get Started", and it "might not work for some Messenger for Android customers" (Meta's m.me docs).
// Say Lia taps Verify and seconds later "Lia Santarrosa" opens a chat with the Page
// — the code was lost, but the timing and the name say who it is.
//
// So when SendPulse tells us a Facebook contact subscribed or wrote (sendpulse-events), we compare
// their Facebook name with every borrower who tapped "Verify via Messenger" in the last 30 minutes:
//   * exactly one strong match, and nobody else close → confirm automatically (through sendpulse-messenger-verify, the same
//     path a code takes);
//   * anything less certain → ask the team on the KYC card ("Is this them?"), never guess.
// Names they type themselves (display name, username, email) must fit closer than the name on their approved ID.

export const MATCH_WINDOW_MS = 30 * 60 * 1000;
// A chat can land a moment before our code row's timestamp (clock skew, a fast phone).
const EARLY_SKEW_MS = 2 * 60 * 1000;

export type MatchStrength = 'strong' | 'weak' | 'none';

export type OpenAttempt = {
   code: string;
   user_id: string;
   created_at: string;
   // Names they typed: display name, email, username.
   names: Array<string | null | undefined>;
   // Names from an approved ID check: full, first + last. From any other check they count as typed.
   idNames?: Array<string | null | undefined>;
};

export type AutoMatchDecision = { kind: 'auto'; attempt: OpenAttempt } | { kind: 'suggest'; attempts: OpenAttempt[] } | { kind: 'none' };

// "Lia M. Santarrósa" → ['lia', 'santarrosa']; letters only, accents folded, 1-letter initials dropped.
export const nameTokens = (raw: string | null | undefined): string[] =>
   (raw ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .split(' ')
      .filter((t) => t.length >= 2);

// Usernames look like "<email local part>-<6 hex>" and email local parts carry digits
// ("liasantarosa97") — strip both down to the letters a person would recognise as their name.
export const handleLetters = (raw: string | null | undefined): string =>
   (raw ?? '')
      .split('@')[0]
      .replace(/-[0-9a-f]{6}$/i, '')
      .toLowerCase()
      .replace(/[^a-z]+/g, '');

const levenshtein = (a: string, b: string): number => {
   if (a === b) return 0;
   let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
   for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
         cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
   }
   return prev[b.length];
};

// Short names must match exactly; longer ones forgive a slip or two ("Santarosa" vs "Santarrosa").
const allowedEdits = (len: number) => (len <= 4 ? 0 : len <= 7 ? 1 : 2);
const similar = (a: string, b: string) => levenshtein(a, b) <= allowedEdits(Math.min(a.length, b.length));

// Small words of many surnames ("dela Cruz", "San Juan"): two people sharing one says little.
const PARTICLES = new Set(['de', 'del', 'dela', 'delos', 'las', 'los', 'san', 'santa']);
/** The words that tell people apart: no particles, nothing under 3 letters (Ma, Jr). */
const ownWords = (tokens: string[]) => tokens.filter((t) => t.length >= 3 && !PARTICLES.has(t));
/** The longest name a person types; more words than this is not one name. */
const MAX_TYPED_WORDS = 5;
/** Longer than any name: not read at all. */
const MAX_TYPED_CHARS = 200;
/** A run-together name may be this much longer than the one it holds. */
const MAX_LONGER = 1.5;

/** Does a name they typed fit this Facebook name well enough to connect without asking? Pure. */
export const typedNameFits = (facebookName: string | null | undefined, typed: string): boolean => {
   if (typed.length > MAX_TYPED_CHARS) return false;
   const fb = nameTokens(facebookName);
   const fbWords = ownWords(fb);
   // Of an email or a username, only the part that can be a name.
   const local = typed.replace(/^\s*(\S+)@\S+\.\S+\s*$/, '$1').replace(/-[0-9a-f]{6}$/i, '');
   const tokens = nameTokens(local);
   if (!fbWords.length || !tokens.length || tokens.length > MAX_TYPED_WORDS) return false;

   // Two words or more, each matched once, and at least half of both names.
   const half = (hits: number, of: number) => hits * 2 >= of;
   const left = ownWords(tokens);
   const typedCount = left.length;
   let hits = 0;
   for (const f of fbWords) {
      const i = left.findIndex((t) => similar(f, t));
      if (i < 0) continue;
      left.splice(i, 1);
      hits++;
   }
   if (hits >= 2 && half(hits, fbWords.length) && half(hits, typedCount)) return true;

   // Run together ("liasantarosa97"). A Facebook name of one surname with its particle ("Dela Cruz") is not enough.
   const fbJoined = fb.join('');
   const j = tokens.join('');
   if (j.length < 8 || fbJoined.length < 8 || (fb.length > 1 && fb.filter((t) => !PARTICLES.has(t)).length < 2)) return false;
   if (j === fbJoined) return true;
   // One word inside a longer name is only a shared surname.
   if (j.includes(fbJoined)) return fbWords.length >= 2 && j.length <= fbJoined.length * MAX_LONGER;
   if (fbJoined.includes(j)) {
      const inside = fbWords.filter((f) => j.includes(f)).length;
      return inside >= 2 && half(inside, fbWords.length);
   }
   return similar(fbJoined, j);
};

export const nameMatchStrength = (
   facebookName: string | null | undefined,
   names: OpenAttempt['names'],
   idNames: OpenAttempt['names'] = []
): MatchStrength => {
   if (nameStrength(facebookName, idNames) === 'strong') return 'strong';
   if (names.some((n) => n && typedNameFits(facebookName, n))) return 'strong';
   // Any other likeness is a question for the team.
   return nameStrength(facebookName, [...names, ...idNames]) === 'none' ? 'none' : 'weak';
};

const nameStrength = (facebookName: string | null | undefined, names: OpenAttempt['names']): MatchStrength => {
   const fb = nameTokens(facebookName);
   if (!fb.length) return 'none';
   const fbJoined = fb.join('');
   let weak = false;

   for (const name of names) {
      if (!name) continue;
      const tokens = nameTokens(name);
      const joined = [tokens.join(''), handleLetters(name)].filter((j) => j.length >= 8);

      // Two or more Facebook name parts each found in this name → strong.
      const hits = fb.filter((f) => f.length >= 3 && tokens.some((t) => similar(f, t))).length;
      if (fb.length >= 2 && hits >= 2) return 'strong';
      if (hits >= 1) weak = true;

      // Run-together handles ("liasantarosa97") against the whole Facebook name.
      for (const j of joined) {
         if (fbJoined.length >= 8 && (similar(fbJoined, j) || j.includes(fbJoined) || fbJoined.includes(j))) return 'strong';
         if (fb.some((f) => f.length >= 4 && j.startsWith(f))) weak = true;
      }
   }
   return weak ? 'weak' : 'none';
};

/** The rule before typed names had to fit closer: any two words, or one run-together name inside the other. Pure. */
export const strongUnderOldRule = (
   facebookName: string | null | undefined,
   names: OpenAttempt['names'],
   idNames: OpenAttempt['names'] = []
): boolean => nameStrength(facebookName, [...names, ...idNames]) === 'strong';

export const decideAutoMatch = (facebookName: string | null | undefined, eventAt: number, attempts: OpenAttempt[]): AutoMatchDecision => {
   const inWindow = attempts.filter((a) => {
      const started = Date.parse(a.created_at);
      return !Number.isNaN(started) && eventAt >= started - EARLY_SKEW_MS && eventAt - started <= MATCH_WINDOW_MS;
   });
   const candidates = inWindow
      .map((attempt) => {
         const strength = nameMatchStrength(facebookName, attempt.names, attempt.idNames);
         const oldStrong = strongUnderOldRule(facebookName, attempt.names, attempt.idNames);
         return { attempt, strength, oldStrong, rank: strength === 'strong' ? 0 : oldStrong ? 1 : 2 };
      })
      .filter((c) => c.strength !== 'none')
      // Best fit first, then newest code: the team gets cards for only the first few.
      .sort((a, b) => a.rank - b.rank || Date.parse(b.attempt.created_at) - Date.parse(a.attempt.created_at));
   if (!candidates.length) return { kind: 'none' };

   // The real owner may have typed only part of their name. So an account that is strong under the old rule alone
   // still stops the automatic connection, and the one we connect must be strong under both rules.
   const close = candidates.filter((c) => c.rank < 2);
   if (close.length === 1 && close[0].strength === 'strong' && close[0].oldStrong) return { kind: 'auto', attempt: close[0].attempt };
   return { kind: 'suggest', attempts: candidates.map((c) => c.attempt) };
};
