// Income interview cards: what each question looks like and says in the approved design (reg-cards/HANDOFF.md):
// the painted place, Moodeng's pose, the lines she types, the answers' wording, her short reply. Pure (tested in
// src/test/interviewCards.test.ts). The question text itself is the engine's (or the AI's validated wording),
// so numbers and follow-ups flow into the same dialogue box.
import { CARD_STRINGS, type CardKey, fill } from '@/app/screen/intake/interviewCards/strings';
import type { Evidence, ILang, InterviewState, Question } from '@/lib/intake/interview';
import type { TurnLine } from '@/lib/intake/typewriter';
import { ORIGINALS_NOTE } from '@/lib/originalsOnly';

type Ask = Extract<Question, { done: false }>;
export const ART = '/intake-interview';
export type Bg = 'bay' | 'earn' | 'home' | 'dusk' | 'hill' | 'lantern' | 'fiesta' | 'steps';
export type Look = { bg: Bg; hip: string };
export const bgUrl = (bg: Bg) => `${ART}/bg-${bg}.webp`;
export const hipUrl = (hip: string) => `${ART}/${hip}.webp`;

const S = (k: CardKey, lang: ILang) => CARD_STRINGS[k][lang];

/** The place and the pose for a question. */
export const lookOf = (q: Ask): Look => {
   if (q.kind === 'video') return { bg: 'bay', hip: q.video === 'v_show' ? 'h-clap' : 'h-listen' };
   if (q.kind === 'photo') return q.photo === 'history' ? { bg: 'earn', hip: 'h-phone' } : { bg: 'home', hip: 'app-hello' };
   if (q.kind === 'follow')
      return q.contra === 'said_vs_shown'
         ? { bg: 'home', hip: 'h-note' }
         : q.contra === 'betting_seen'
           ? { bg: 'bay', hip: 'h-phone' }
           : { bg: 'dusk', hip: 'h-think' };
   if (q.level > 1) return { bg: 'earn', hip: 'h-think' };
   return { bg: 'earn', hip: q.fact === 'payday' ? 'h-calendar' : q.fact === 'kept' ? 'h-income' : 'h-note' };
};

/**
 * Our AI made out no words in their recording of this question: 'again' = one more recording, 'type' = they type it.
 * Null = heard, not recorded yet, or recorded on a server that does not check. Pure.
 */
export const notHeardOf = (q: Ask, state: Pick<InterviewState, 'vids'>): 'again' | 'type' | null => {
   const st = q.kind === 'video' && q.video ? state.vids[q.video] : undefined;
   return st?.unheard && !st.done ? (q.allowVideo ? 'again' : 'type') : null;
};

/** What she types for this question: a "thinks first" line on the simpler wordings, a lead-in before a video. */
export const linesOf = (q: Ask, text: string, lang: ILang, notHeard: 'again' | 'type' | null = null, last: 'unclear' | 'unread' | null = null): TurnLine[] => {
   // last: the recording just sent had a voice whose words could not be made out (the sound check), or our video AI
   // gave nothing back for it (then nobody says it was not heard).
   if (notHeard === 'again') return [{ text: S(last === 'unclear' ? 'vUnclear' : 'vUnheard', lang) }, { text }];
   if (notHeard) return [{ text: S(last === 'unread' ? 'vTypeToo' : 'vUnheardType', lang) }, { text }];
   if (q.kind === 'video') return [{ text: S(q.video === 'v_show' ? 'sPre' : 'vPre', lang) }, { text }];
   if (q.kind === 'fact' && q.level === 2) return [{ text: S('think2', lang), think: true }, { text }];
   if (q.kind === 'fact' && q.level === 3) return [{ text: S('think3', lang), think: true }, { text }];
   return [{ text }];
};

/** The approved wording for an answer, when it means the same as the engine's option (ids never change). */
const WORDS: Record<string, Record<string, CardKey>> = {
   payday: { day: 'qpDay', week: 'qpWeek', d1530: 'qp1530', changes: 'qpChanges' },
   said_vs_shown: { proof_right: 'helpO1', sales: 'helpO2', cash: 'helpO3', other_account: 'helpO4' },
   lump_vs_rate: { team: 'f1Team' },
   betting_seen: { bet_yes: 'btA', bet_less: 'btB' }
};
/** The engine still takes these, but the page does not offer them: a ready excuse is what a gambler taps (2026-12-27). */
const NOT_SHOWN: Record<string, string[]> = { betting_seen: ['bet_not_me'] };
export const optionsOf = (q: Ask, options: Array<{ id: string; label: string }>, lang: ILang) => {
   const map = WORDS[q.kind === 'follow' ? (q.contra ?? '') : q.kind === 'fact' ? (q.fact ?? '') : ''] ?? {};
   const hidden = (q.kind === 'follow' && NOT_SHOWN[q.contra ?? '']) || [];
   return options.filter((o) => !hidden.includes(o.id)).map((o) => (map[o.id] ? { ...o, label: S(map[o.id], lang) } : o));
};

/** Her short reply after an answer (700 ms after it is typed), before the next question. */
export const replyOf = (q: Ask, picked: string | null, lang: ILang): string => {
   if (q.kind === 'follow' && q.contra === 'said_vs_shown')
      return picked === 'sales' ? S('helpF2', lang) : picked === 'other_account' ? S('helpF4', lang) : S('helpF3', lang);
   if (q.kind === 'follow' && q.contra === 'betting_seen') return S('btFb', lang);
   if (q.kind === 'follow') return S('f1Fb', lang);
   if (q.kind === 'video') return S('vSent', lang);
   if (q.kind === 'photo') return S(q.photo === 'history' ? 'hFb' : 'fbGot', lang);
   if (picked === 'unsure' || picked === 'none') return S('fbIdk', lang);
   return S(q.fact === 'payday' || q.fact === 'household' ? 'fbHelps' : 'fbGot', lang);
};

/** "Question 2 of about 5" / "Video 1 of about 3" (the count never moves for a simpler wording). */
export const kickOf = (q: Ask, lang: ILang) =>
   fill(S(q.kind === 'video' ? 'vOf' : 'qOf', lang), { n: q.progress.n, m: q.progress.of });

/** The receive card for a photo ask: the word for the document and its three notes. */
export const dropOf = (photo: string | null, lang: ILang) =>
   photo === 'bill'
      ? { doc: S('docBill', lang), hi: S('bHi', lang), notes: [S('bN1', lang), S('bN2', lang), ORIGINALS_NOTE[lang]], btn: S('bBtn', lang) }
      : photo === 'other_account'
        ? { doc: S('docPhoto', lang), hi: S('oHi', lang), notes: [S('oN1', lang), S('oN2', lang), ORIGINALS_NOTE[lang]], btn: S('oBtn', lang) }
        : { doc: S('docProof', lang), hi: S('recvHi', lang), notes: [S('recvN1', lang), S('recvN2', lang), S('recvN3', lang), ORIGINALS_NOTE[lang]], btn: S('recvBtn', lang) };

/** The help rounds' other ways, by item (the help table's alternative, said as on the design's chooser). */
export const ALT_WAYS: Record<string, Array<{ id: string; label: CardKey; sub: CardKey }>> = {
   proof: [{ id: 'employer_chat_deposits', label: 'a1', sub: 'a1s' }],
   bill: [
      { id: 'landlord', label: 'a2', sub: 'a2s' },
      { id: 'barangay', label: 'a3', sub: 'a3s' }
   ],
   history: [{ id: 'passbook', label: 'a4', sub: 'a4s' }],
   late_bill: [{ id: 'payment_plan', label: 'a5', sub: 'a5s' }],
   lending_app: [{ id: 'last_payment', label: 'a6', sub: 'a6s' }]
};

/** The help ask's line on the card (the server's words, except where the design has its own). */
export const almostLine = (item: string, alt: string | null, serverText: string, lang: ILang) => {
   if (item === 'history' && !alt) return S('alQHist', lang);
   if (item === 'history' && alt === 'passbook') return S('alQPassbook', lang);
   if (item === 'bill' && !alt) return S('alQBill', lang);
   return serverText;
};

/** "Welcome back! 2 things left.": what is done and what is still open (the count follows the open items). */
export const resumeItems = (
   ev: Evidence,
   need: { history: boolean; bill: boolean },
   answersOpen: boolean,
   lang: ILang
): { line: string; items: Array<{ label: string; done: boolean }>; left: number } => {
   const items = [
      { label: S('rs1', lang), done: ev.hasProof },
      { label: S('rs2', lang), done: !answersOpen },
      ...(need.history ? [{ label: S('rs3', lang), done: ev.hasHistory }] : []),
      ...(need.bill ? [{ label: S('rs4', lang), done: ev.hasBill }] : [])
   ];
   const left = items.filter((i) => !i.done).length;
   return { line: left === 1 ? S('rsLine1', lang) : fill(S('rsLine', lang), { n: left }), items, left };
};

/** "Try again 30 days from now": the date as people read it (Manila). */
export const dateWords = (ymd: string | null | undefined, lang: ILang) => {
   if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
   const d = new Date(`${ymd}T12:00:00+08:00`);
   return d.toLocaleDateString(lang === 'fil' ? 'fil-PH' : 'en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
};

/** Which video fallback is offered, in the approved order (3.10 addendum 2), after a recording that did not work. */
export const videoFallbacks = (o: { attemptsLeft: number; cameraApp: boolean; chromeHelp: boolean; typeAllowed: boolean }) =>
   [
      o.attemptsLeft > 0 ? 'again' : null,
      o.cameraApp ? 'camera_app' : null,
      o.chromeHelp ? 'chrome' : null,
      o.typeAllowed ? 'type' : null
   ].filter((x): x is 'again' | 'camera_app' | 'chrome' | 'type' => x !== null);

/** "What would help next time", worded on the card from the server's item keys (never its sentence). */
const WOULD: Record<string, CardKey> = { history: 'nn1', bill: 'nn2', proof: 'nnProof', late_bill: 'nnLate', lending_app: 'nnApp', fact: 'nnFact' };
export const wouldWords = (keys: string[] | undefined, lang: ILang) =>
   [...new Set((keys ?? []).filter((k) => k in WOULD).map((k) => S(WOULD[k], lang)))];
