// Garbled print on a photo of a paper (George, 2026-12-22: "can we do a rule where if things are spelled wrong it gets a
// rejection ... but i know also ai itself would find words spelled wrong which are actually right", and "names like
// maribank etc. must be correct or else it is AI leading to a rejection and asking them to contact us to continue").
//
// AI picture tools can't write: "Unfiorm" for "Uniform", "Metocbark" for "Metrobank". Two things are looked at:
//   words   printed words that spell nothing. One or two are normal on honest papers (a payroll screen really says
//           "Goverment", a real receipt "MNEY"), so words alone need GARBLED_WORDS of them.
//   names   the printed name of a bank, wallet or government agency we know (KNOWN_NAMES). The reader only copies the
//           letters; whether they are right is checked here, in code, against the list. One wrong name with nothing else
//           wrong goes to a person: on a real statement the phone's page counter covered half the logo, and both reads
//           saw another letter. The same name printed right elsewhere on the photo clears it.
// The reader is not asked "was this made by AI?": tried, and it said no to a photo with six garbled words.
//
// Never on one read: a photo with something on it is read again, and only what BOTH reads copied the same way counts.
// It says the photo can't be trusted, not that the person lied: "enhance photo" apps garble a real payslip too. So the
// paper is refused and they are asked to message us; nobody's account is turned down by this.
//
//   switch   telegram_bot_settings.garbled_words = 'on'. Anything else, or no row = nothing is read.
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { toBase64 } from './base64.ts';
import { GEMINI_MODEL, geminiFetch } from './geminiModel.ts';
import { askAgain, isWaiting, LOOK_MAX_PHOTOS, LOOK_SIDE_BY_SIDE, type LookTime, sideBySide } from './notLooked.ts';

export const GARBLED_WORDS_KEY = 'garbled_words';
export const garbledWordsOn = (rows: unknown): boolean =>
   String(
      (Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : []).find((r) => r?.key === GARBLED_WORDS_KEY)?.value ??
         ''
   )
      .trim()
      .toLowerCase() === 'on';

/** This many garbled words, the same in both reads = refused. Of about 270 saved photos the honest ones had 2 at most, the fakes 5 or more. */
export const GARBLED_WORDS = 4;
/** From here a person looks, and a photo gets its second read. */
export const LOOK_WORDS = 3;

/** Red: the paper is refused. */
export const GARBLED_FLAG = 'garbled_print';
/** Orange: a person looks, no automatic yes. */
export const GARBLED_LOOK_FLAG = 'garbled_print_look';
/** Orange: an earlier paper of theirs was refused for this, so a person decides on the next one. */
export const GARBLED_BEFORE_FLAG = 'garbled_print_before';

/**
 * Banks, wallets and agencies whose own name is never printed wrong by themselves. Letters only, lower case, every way it
 * is really written. Names under 5 letters (SSS, BDO, BPI, Maya) are left out: one misread letter would accuse anyone.
 */
const KNOWN_NAMES: Record<string, readonly string[]> = {
   GCash: ['gcash', 'globegcash'],
   PayMaya: ['paymaya', 'mayabank', 'mayaphilippines'],
   MariBank: ['maribank'],
   SeaBank: ['seabank'],
   GoTyme: ['gotyme', 'gotymebank'],
   Metrobank: ['metrobank', 'metropolitanbank', 'metropolitanbankandtrust'],
   Landbank: ['landbank', 'landbankofthephilippines'],
   UnionBank: ['unionbank'],
   'Security Bank': ['securitybank'],
   Chinabank: ['chinabank', 'chinabanking', 'chinabankingcorporation'],
   EastWest: ['eastwest', 'eastwestbank'],
   PSBank: ['psbank', 'philippinesavingsbank'],
   Maybank: ['maybank'],
   'Philippine National Bank': ['philippinenationalbank'],
   'Pag-IBIG': ['pagibig', 'pagibigfund', 'homedevelopmentmutualfund'],
   PhilHealth: ['philhealth', 'philippinehealthinsurance'],
   'Social Security System': ['socialsecuritysystem'],
   InstaPay: ['instapay'],
   PESONet: ['pesonet'],
   BancNet: ['bancnet'],
   ShopeePay: ['shopeepay', 'spaylater'],
   GrabPay: ['grabpay'],
   'Cebuana Lhuillier': ['cebuanalhuillier', 'cebuana', 'mlhuillier'],
   'Western Union': ['westernunion'],
   MoneyGram: ['moneygram'],
   GoPay: ['gopay'],
   'Bank Mandiri': ['bankmandiri', 'mandiri', 'livinbymandiri'],
   'Bank Rakyat Indonesia': ['bankrakyatindonesia'],
   'Bank Central Asia': ['bankcentralasia'],
   'Bank Negara Indonesia': ['banknegaraindonesia'],
   BPJS: ['bpjsketenagakerjaan', 'bpjskesehatan', 'ketenagakerjaan', 'kesehatan']
};
const ALL_NAMES = Object.values(KNOWN_NAMES).flat();
const letters = (s: unknown): string =>
   String(s ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z]/g, '');

/** Letters to change, add, drop, or swap with their neighbour to get from one to the other. Pure. */
export const lettersApart = (a: string, b: string): number => {
   const d = Array.from({ length: a.length + 1 }, (_, i) =>
      Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
   );
   for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) {
         d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
         if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
   return d[a.length][b.length];
};

/**
 * The known name this print gets wrong, or null: right, cut short ("Metroban" at an edge), another real name, or not
 * close enough to be the same word. `is` = the name the reader says it stands for; without one we know, nothing. Pure.
 */
export const wrongName = (printed: string, is: string): string | null => {
   const p = letters(printed);
   const said = letters(is);
   const name = Object.keys(KNOWN_NAMES).find((n) => letters(n) === said || KNOWN_NAMES[n].some((a) => a === said || said.startsWith(a)));
   if (!name || p.length < 4) return null;
   // Right, with or without words around it ("Metrobank Savings"), or part of a right name.
   if (ALL_NAMES.some((a) => p.includes(a) || a.startsWith(p) || a.endsWith(p))) return null;
   const near = Math.min(...KNOWN_NAMES[name].map((a) => lettersApart(p, a) / a.length));
   return near <= 0.34 ? name : null;
};

export type Wrong = { printed: string; should_be: string };
export type WordsRead = { words: Wrong[]; names: Wrong[]; /** Known names printed right. */ right: string[] };

const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 60) : '');
const listOf = (v: unknown): Array<Record<string, unknown>> =>
   (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []).slice(0, 80);

/** One read's answer, with everything that is not a clear misprint taken out. Pure. */
export const wordsOf = (raw: Record<string, unknown>): WordsRead => {
   const right = listOf(raw.names).flatMap((n) => {
      const p = letters(n.printed);
      return Object.keys(KNOWN_NAMES).filter((name) => KNOWN_NAMES[name].some((a) => p.includes(a)));
   });
   const names = listOf(raw.names).flatMap((n) => {
      const printed = text(n.printed);
      const name = wrongName(printed, text(n.is));
      return name ? [{ printed, should_be: name }] : [];
   });
   const isName = new Set(names.map((n) => letters(n.printed)));
   const words = listOf(raw.wrong_words).flatMap((w) => {
      const printed = text(w.printed);
      const should = text(w.should_be);
      const [a, b] = [letters(printed), letters(should)];
      // Too short, the same word, a plural, or a name (those are checked against the list only).
      if (a.length < 4 || b.length < 4 || a === b || `${a}s` === b || a === `${b}s` || isName.has(a) || ALL_NAMES.includes(b)) return [];
      return [{ printed, should_be: should }];
   });
   const seen = new Set<string>();
   const once = (list: Wrong[]) => list.filter((w) => !seen.has(letters(w.printed)) && Boolean(seen.add(letters(w.printed))));
   return { words: once(words), names: once(names), right };
};

const both = (a: Wrong[], b: Wrong[]): Wrong[] => a.filter((w) => b.some((x) => letters(x.printed) === letters(w.printed)));

export type Garbled = { page: number; words: Wrong[]; names: Wrong[]; level: 'fake' | 'look' | 'note' };

/** Does the first read need a second? Pure. */
export const readAgain = (r: WordsRead): boolean => r.names.length > 0 || r.words.length >= LOOK_WORDS;

/** What two reads of the same photo agree on; null = nothing. Pure. */
export const agreed = (a: WordsRead, b: WordsRead, page: number): Garbled | null => {
   const words = both(a.words, b.words);
   const names = both(a.names, b.names).filter((n) => ![...a.right, ...b.right].includes(n.should_be));
   if (!words.length && !names.length) return null;
   const banks = new Set(names.map((n) => n.should_be)).size;
   const fake = words.length >= GARBLED_WORDS || banks >= 2 || (banks === 1 && words.length >= 2);
   const level = fake ? 'fake' : names.length || words.length >= LOOK_WORDS ? 'look' : 'note';
   return { page, words, names, level };
};

const RANK = { fake: 0, look: 1, note: 2 } as const;
/** The flag for the team, or null. Only the worst photo speaks. Pure. */
export const garbledFlag = (
   found: readonly Garbled[],
   photos: number
): { code: string; severity: 'red' | 'orange'; detail: string } | null => {
   const worst = [...found].sort((a, b) => RANK[a.level] - RANK[b.level])[0];
   if (!worst || worst.level === 'note') return null;
   const quote = (w: Wrong) => `“${w.printed}” for ${w.should_be}`;
   const list = [...worst.names, ...worst.words];
   const shown = list.slice(0, 4).map(quote).join(', ');
   const more = list.length > 4 ? ` and ${list.length - 4} more` : '';
   const where = photos > 1 ? ` on photo ${worst.page}` : '';
   return worst.level === 'fake'
      ? { code: GARBLED_FLAG, severity: 'red', detail: `Printed words came out wrong${where}: ${shown}${more}. AI picture tools do this.` }
      : {
           code: GARBLED_LOOK_FLAG,
           severity: 'orange',
           detail: `Some printed words look misspelled${where}: ${shown}${more}. Please look at the photo.`
        };
};

const SYSTEM = `You proofread photos of papers (payslips, letters, receipts, app screens) sent to a lender in the Philippines or Indonesia. AI image tools often garble printed words: "Unfiorm" for "Uniform". Your job is to copy what is PRINTED, letter by letter, never what it should say.

List "wrong_words": every PRINTED word that is clearly readable and is spelled wrong. For each: "printed" (letter by letter, exactly as on the paper) and "should_be" (the ordinary word it stands for).
Leave out, always: names of people, companies, places, streets and products; abbreviations and codes (SSS, PHIC, HDMF, OT, Allow., Ded.); Filipino, Bisaya, Indonesian or Taglish words; handwriting; words that are blurred, small, folded, covered, or cut off at an edge; missing spaces, capital letters, punctuation; British or American spelling.
Look at each letter twice before you list a word. Most papers have none: then the list is empty. Never guess.

List "names": every printed name of one of these, right or wrong: ${Object.keys(KNOWN_NAMES).join(', ')}. For each: "printed" (letter by letter, exactly the letters on the paper, also when they are wrong: do not correct it) and "is" (which one of the list it stands for). Leave out names that are handwritten, blurred, too small to read each letter, covered, or cut off at an edge, and names of any other company or person. A logo with something over part of it is covered. The same spelling more than once: list it once. None on the paper: the list is empty.

Reply with JSON only: {"wrong_words":[{"printed":"","should_be":""}],"names":[{"printed":"","is":""}]}`;

/** A full payslip takes 20 to 40 s. */
const READ_MS = 60_000;
export type WordsPhoto = { mime: string; bytes: Uint8Array };
type ReadOne = (photo: WordsPhoto, ms?: number) => Promise<WordsRead | null>;

/** One read by Gemini; null = no answer (AI down, refused, too slow). `line` = Claude may answer it (claudeLine.ts): throws only when it waits for that. */
export const readWith =
   (key: string, line = false): ReadOne =>
   async (photo, ms = READ_MS) => {
      try {
         // Not through statementGemini.ts: that imports incomeDocs.ts, which imports this file.
         const res = await geminiFetch(key, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(ms),
            body: JSON.stringify({
               systemInstruction: { parts: [{ text: SYSTEM }] },
               contents: [
                  {
                     role: 'user',
                     parts: [
                        { inlineData: { mimeType: photo.mime, data: toBase64(photo.bytes) } },
                        { text: 'Proofread this paper. Reply in json.' }
                     ]
                  }
               ],
               generationConfig: {
                  responseMimeType: 'application/json',
                  temperature: 0.2,
                  maxOutputTokens: 8000,
                  thinkingConfig: { thinkingLevel: 'low' },
                  mediaResolution: 'MEDIA_RESOLUTION_HIGH'
               }
            })
         }, undefined, undefined, line ? 'garbled_words' : undefined);
         if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 120)}`);
         const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
         logAiUsage('garbled_words', GEMINI_MODEL, geminiTokens(json));
         const answer = (json.candidates?.[0]?.content?.parts ?? [])
            .filter((p) => !p.thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join('');
         // No answer or one cut off in the middle is not json: it throws, and the photo counts as not read.
         return wordsOf(JSON.parse(answer) as Record<string, unknown>);
      } catch (err) {
         if (line && isWaiting(err)) throw err;
         console.warn('garbled words: not read', err instanceof Error ? err.message.slice(0, 160) : err);
         return null;
      }
   };

/** What was found, and the photos nobody knows about: no answer, or none to the second read of a find (notLooked.ts). */
export type GarbledLook = { found: Garbled[]; /** Their places in the list of photos. */ open: number[]; /** Some of them wait for Claude's batch. */ waits?: true };
/** All looks of a send are done by then: incomeDocs.ts waits for them right after the read of the paper. */
const LOOK_MS = 85_000;
/** Every photo of a send looked at. Never throws. */
export const lookForGarbled = async (
   photos: readonly WordsPhoto[],
   readOnce: ReadOne,
   time: LookTime = { until: Date.now() + LOOK_MS }
): Promise<GarbledLook> => {
   const open: number[] = photos.flatMap((_p, i) => (i >= LOOK_MAX_PHOTOS ? [i] : []));
   let waits = false;
   const found = await sideBySide(photos.slice(0, LOOK_MAX_PHOTOS), LOOK_SIDE_BY_SIDE, async (photo, i) => {
      const read = () => askAgain((ms) => readOnce(photo, ms), READ_MS, time);
      try {
         const first = await read();
         if (first && !readAgain(first)) return null;
         const second = first && (await read());
         if (first && second) return agreed(first, second, i + 1);
      } catch (err) {
         // One photo that waits never stops the others: they must get into the line too.
         if (!isWaiting(err)) throw err;
         waits = true;
      }
      open.push(i);
      return null;
   });
   return { found: found.filter((g): g is Garbled => g !== null), open: open.sort((a, b) => a - b), ...(waits ? { waits: true as const } : {}) };
};
export const findGarbled = async (photos: readonly WordsPhoto[], read: ReadOne, time?: LookTime): Promise<Garbled[]> =>
   (await lookForGarbled(photos, read, time)).found;

type GarbledFlag = ReturnType<typeof garbledFlag>;
/**
 * Claude's line answers the second read with the answer of the first, so nothing was seen twice: what would be red is for a person to
 * look at, never the red flag. Pure.
 */
export const seenOnce = (flag: GarbledFlag): GarbledFlag =>
   flag?.severity === 'red' ? { code: GARBLED_LOOK_FLAG, severity: 'orange', detail: `${flag.detail} Read only once: please look at the photo.` } : flag;
/**
 * The flag for a send's photos, and which photos got no answer. No key = none did. Never throws. `line` = Claude may answer
 * (claudeLine.ts, given only by the grade of a sign-up): then never the red flag; `once` = it would have been red if two reads had seen it.
 */
export const garbledLook = async (
   photos: readonly WordsPhoto[],
   keyOf: () => Promise<string | null>,
   line = false
): Promise<{ flag: GarbledFlag; open: number[]; waits?: true; once?: true }> => {
   const none = { flag: null, open: photos.map((_p, i) => i) };
   try {
      const key = photos.length ? await keyOf() : null;
      if (!key) return none;
      const { found, open, waits } = await lookForGarbled(photos, readWith(key, line));
      const flag = garbledFlag(found, photos.length);
      return { flag: line ? seenOnce(flag) : flag, open, ...(waits ? { waits } : {}), ...(line && flag?.severity === 'red' ? { once: true as const } : {}) };
   } catch {
      return none;
   }
};
/** The line on a sign-up card. */
export const garbledLineOf = (detail: string): string => `🖨️ ${detail} Not auto-approved; your call.`;
