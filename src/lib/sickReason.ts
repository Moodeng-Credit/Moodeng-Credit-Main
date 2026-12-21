// Someone is sick (George, 2026-12-15: "we should have asked how bad is it"). When the loan reason a borrower typed
// mentions illness, the request form asks four quick questions before it goes out: who, how serious, more costs, who
// else pays. The answers are health information: saved apart from the request (public.loan_sick_answers, team only),
// never on public.loans, which everyone can read while the request is open. They never block a request.
//
// Same lists and level rule as supabase/functions/_shared/sickReason.ts and migration 20261215120000;
// src/test/sickReason.test.ts compares the copies.

export type SickQuestionKey = 'who' | 'severity' | 'more_costs' | 'payer';
/**
 * what_happened: asked first when the reason is only "emergency" / "urgent" / "unexpected" (isVagueReason). "Someone is
 * sick or hurt" goes on to the four sick questions; any other answer ends it, and who stays null.
 */
export type SickAnswers = {
   what_happened?: string | null;
   who: string | null;
   severity: string | null;
   more_costs: string | null;
   payer: string | null;
};
/**
 * What the loan is for, as the papers rule reads it: their words, plus "a bill that can't wait" when they tapped that on
 * "What happened?". Only "Emergency" never names the bill. Twin of app_private.papers_loan_reason (20261216170000). Pure.
 */
export const papersReason = (reason: string, answers: Pick<SickAnswers, 'what_happened'> | null | undefined): string =>
   answers?.what_happened === 'bill' ? `${reason} / a bill that can't wait` : reason;
export type SickLevel = 'low' | 'some' | 'high';

export const SICK_SUBTITLE = 'Only the Moodeng team sees this.';

export const SICK_QUESTIONS: ReadonlyArray<{
   key: SickQuestionKey;
   title: string;
   options: ReadonlyArray<{ value: string; label: string }>;
}> = [
   {
      key: 'who',
      title: 'Who is sick?',
      options: [
         { value: 'me', label: 'Me' },
         { value: 'child', label: 'My child' },
         { value: 'parent', label: 'My parent' },
         { value: 'partner', label: 'My husband, wife or partner' },
         { value: 'other', label: 'Another relative or friend' },
         { value: 'nobody', label: 'No one is sick' }
      ]
   },
   {
      key: 'severity',
      title: 'How are they now?',
      options: [
         { value: 'better', label: 'Getting better' },
         { value: 'treated', label: 'Still being treated' },
         { value: 'hospital', label: 'In the hospital now' },
         { value: 'long_term', label: 'A long-term illness' },
         { value: 'rather_not', label: "I'd rather not say" }
      ]
   },
   {
      key: 'more_costs',
      title: 'Will there be more costs after this?',
      options: [
         { value: 'none', label: 'No more costs' },
         { value: 'under_2k', label: 'Under ₱2,000' },
         { value: '2k_10k', label: '₱2,000 to ₱10,000' },
         { value: 'over_10k', label: 'Over ₱10,000' },
         { value: 'not_sure', label: 'Not sure yet' }
      ]
   },
   {
      key: 'payer',
      title: 'Who else is helping to pay?',
      options: [
         { value: 'family', label: 'My family' },
         { value: 'insurance', label: 'Insurance or PhilHealth' },
         { value: 'charity', label: 'Government or charity' },
         { value: 'no_one', label: 'No one, just me' }
      ]
   }
];

// "What happened?" (George, 2026-12-15): 13 funded loans said only "emergency", "urgent" or "unexpected". One tap.
export const WHAT_HAPPENED = {
   title: 'What happened?',
   options: [
      { value: 'sick', label: 'Someone is sick or hurt' },
      { value: 'accident', label: 'An accident, or something broke' },
      { value: 'death', label: 'A death in the family' },
      { value: 'income', label: 'I lost work or my pay is late' },
      { value: 'bill', label: "A bill that can't wait" },
      { value: 'just_in_case', label: "Nothing yet, it's just in case" },
      { value: 'other', label: 'Something else' }
   ]
} as const;

/** The question's title; "How are you now?" when they are the one who is sick. Pure. */
export const sickTitle = (key: SickQuestionKey, who: string | null): string =>
   key === 'severity' && who === 'me' ? 'How are you now?' : (SICK_QUESTIONS.find((q) => q.key === key)?.title ?? '');

// Filipino — NEEDS A NATIVE SPEAKER CHECK (written 2026-12-15). Merged into filipinoScreenTranslations.
export const SICK_FIL: Record<string, string> = {
   'A few quick questions': 'Ilang mabilis na tanong',
   [SICK_SUBTITLE]: 'Moodeng team lang ang makakakita nito.',
   'Who is sick?': 'Sino ang may sakit?',
   Me: 'Ako',
   'My child': 'Anak ko',
   'My parent': 'Magulang ko',
   'My husband, wife or partner': 'Asawa o partner ko',
   'Another relative or friend': 'Ibang kamag-anak o kaibigan',
   'No one is sick': 'Walang may sakit',
   'How are they now?': 'Kumusta na siya ngayon?',
   'How are you now?': 'Kumusta ka na ngayon?',
   'Getting better': 'Gumagaling na',
   'Still being treated': 'Ginagamot pa',
   'In the hospital now': 'Nasa ospital ngayon',
   'A long-term illness': 'Matagalang sakit',
   'Will there be more costs after this?': 'May mga gastos pa ba pagkatapos nito?',
   'No more costs': 'Wala nang gastos',
   'Under ₱2,000': 'Mas mababa sa ₱2,000',
   '₱2,000 to ₱10,000': '₱2,000 hanggang ₱10,000',
   'Over ₱10,000': 'Higit sa ₱10,000',
   'Not sure yet': 'Hindi pa sigurado',
   'Who else is helping to pay?': 'Sino pa ang tumutulong magbayad?',
   'My family': 'Pamilya ko',
   'Insurance or PhilHealth': 'Insurance o PhilHealth',
   'Government or charity': 'Gobyerno o charity',
   'No one, just me': 'Wala, ako lang',
   'What happened?': 'Ano ang nangyari?',
   'Someone is sick or hurt': 'May nagkasakit o nasaktan',
   'An accident, or something broke': 'Aksidente, o may nasira',
   'A death in the family': 'May namatay sa pamilya',
   'I lost work or my pay is late': 'Nawalan ako ng trabaho o late ang sahod',
   "A bill that can't wait": 'Bayarin na hindi na makapaghintay',
   "Nothing yet, it's just in case": 'Wala pa, para lang may handa',
   'Something else': 'Iba pa'
};

// ── Does the reason mention illness? ──
// Leans towards asking: a wrong hit costs one tap ("No one is sick"). Bare "ill" is left out ("Ill pay on time").
export const ILLNESS =
   /\b(sick(ness)?|illness(es)?|(?:is|am|are|was|got|fell|been|very|seriously|critically|terminally)\s+ill|disease|hospital\w*|ospital|medic(?:al|ine|ines|ation|ations)\w*|meds?|surgery|surgeries|operasyon|dialysis|lab(?:oratory)?\s+(?:tests?|exams?|results?|works?|requests?)|blood\s?(?:works?|tests?|chem\w*|extractions?|transfusions?)|x-?rays?|ultrasounds?|ct\s?scans?|mri|ecg|vaccin\w*|dental|dentists?|maternity|giving\s+birth|(?:pa|ma)nganganak|nanganak|chemo\w*|cancer|stroke|fever|dengue|pneumonia|injur(?:y|ies|ed)|confine[dm]\w*|check-?\s?ups?|doctors?|clinics?|therapy|prescri\w+|pregnan\w+|gamot|may\s?sakit|nagkasakit)\b/i;
// A hospital that is their school or their job is not illness. Only when the words sit together: "hospital bill for my
// father, I will repay from my work" is still illness.
const PLACE = '(?:hospital|ospital|clinics?|doctors?|medical)';
export const SCHOOL_OR_JOB = new RegExp(
   [
      `\\b(?:school|nursing|student)\\s+${PLACE}\\b`,
      `\\b${PLACE}\\s+(?:duty|duties|uniforms?|materials|supplies|requirements?|internship|ojt|job|work|staff|exams?|school|books?)\\b`,
      `\\b(?:work|working|job|duty|ojt|internship)\\s+(?:in|at|for|as)\\s+(?:an?\\s+|the\\s+|our\\s+|my\\s+)?${PLACE}\\b`
   ].join('|'),
   'gi'
);

/** True when the reason is about somebody's health. School or a job in a hospital does not count. Pure. */
export const mentionsSickness = (reason: string): boolean => ILLNESS.test((reason ?? '').normalize('NFKC').replace(SCHOOL_OR_JOB, ' '));

// ── Is the reason only "emergency"? ──
// Asked when the reason says emergency / urgent / unexpected and does not say what it is. Illness has its own
// questions; a named cause (an accident, a typhoon, a funeral, rent) is detail enough. Leans towards asking: one tap.
const EMERGENCY = /\b(emergenc\w*|urgent\w*|unexpected\w*|unforeseen|biglaan\w*|(?:ka)?gipit\w*)\b/i;
const NAMED_CAUSE =
   /\b(accident\w*|aksidente|typhoon|bagyo|flood\w*|baha|fire|sunog|funeral|burial|wake|burol|lamay|died|death|passed\s+away|namatay|repairs?|broken|nasira|sira|stolen|robbed|nanakaw|tuition|rent|evict\w*|laid\s+off|lost\s+my\s+job)\b/i;

/** True when the reason gives "emergency" (or urgent, unexpected) and nothing about what it is. Pure. */
export const isVagueReason = (reason: string): boolean => {
   const r = (reason ?? '').normalize('NFKC');
   return EMERGENCY.test(r) && !NAMED_CAUSE.test(r) && !mentionsSickness(r);
};

/** Same rule as the server's sickLevel: what matters is the cost still to come. Pure. */
export const sickLevel = (a: SickAnswers): SickLevel => {
   if (a.who === 'nobody') return 'low';
   const c = a.more_costs;
   if (c === 'over_10k') return 'high';
   if (c === 'none') return a.severity === 'better' || a.severity === 'treated' ? 'low' : 'some';
   if (a.severity === 'long_term' && c !== 'under_2k') return 'high';
   if (a.payer === 'no_one' && (c === '2k_10k' || (c === 'not_sure' && a.severity === 'hospital'))) return 'high';
   return 'some';
};

/** The next question to ask, or null when they are done ("No one is sick" ends it). Pure. */
export const nextSickQuestion = (a: Partial<SickAnswers>): SickQuestionKey | null => {
   if (a.who === 'nobody') return null;
   if (a.what_happened && a.what_happened !== 'sick') return null;
   return SICK_QUESTIONS.find((q) => !a[q.key])?.key ?? null;
};

// ── Kept until the request is sent ──
// The form can stop for hours (ID check, proof of income) and phones reload the page on the way back, so the answers
// wait on the phone, tied to this borrower and this exact reason. A new reason = asked again. Codes only, no text.
const KEY = 'moodeng-loan-sick-answers';
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
const sameReason = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

let memory: { userId: string; reason: string; savedAt: number; answers: SickAnswers } | null = null;

export const keepSickAnswers = (userId: string, reason: string, answers: SickAnswers) => {
   memory = { userId, reason, savedAt: Date.now(), answers };
   try {
      window.localStorage.setItem(KEY, JSON.stringify(memory));
   } catch {
      // Private mode: the copy in memory still works until a reload.
   }
};

export const keptSickAnswers = (userId: string, reason: string): SickAnswers | null => {
   let kept = memory;
   if (!kept) {
      try {
         kept = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as typeof memory;
      } catch {
         return null;
      }
   }
   if (!kept?.answers || kept.userId !== userId || typeof kept.reason !== 'string' || !sameReason(kept.reason, reason)) return null;
   return Date.now() - Number(kept.savedAt) <= KEEP_MS && nextSickQuestion(kept.answers) === null ? kept.answers : null;
};

export const clearSickAnswers = () => {
   memory = null;
   try {
      window.localStorage.removeItem(KEY);
   } catch {
      // Nothing kept.
   }
};
