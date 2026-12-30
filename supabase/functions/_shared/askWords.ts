// Which papers a message asks for, by fixed words, English and Taglish. For what a person of the team types in the
// Page inbox (metaEchoes.ts): it is counted like any other ask (public.typed_asks → app_private.paper_asks).
// Loose on purpose: a false hit counts one ask too many, a miss counts none. No AI, nothing saved here. Pure.
//
// A paper counts when the same sentence asks for it. "Thanks for sending your payslip" and "we got your history" ask for
// nothing; "we got your payslip, please send your history" asks for the history only.

/** The list's names of the papers (app_private.paper_of_item). The hospital bill is 'papers_bill_medical' there: 'papers_bill' is the ordinary bill. */
const PAPERS: Array<[string, RegExp]> = [
   [
      'papers_history',
      /(?<!\b(?:loan|credit|repayment|medical|chat|call|work|job|employment|travel)[ -])\bhistor(?:y|ies)\b|\bstatements?\b|\btransactions\b|\b(?:gcash|maya|bank)\b[^,;]{0,30}\bscreen ?shots?\b|\bscreen ?shots?\b[^,;]{0,30}\b(?:gcash|maya|bank)\b/
   ],
   ['papers_payslips', /\b(?:pay|sahod|sweldo|salary)[ -]?slips?\b|\bcoe\b|\bcertificates? of employment\b/],
   ['papers_electric', /\belectric(?:ity|al)? bills?\b|\bkuryente\b|\bmeralco\b/],
   ['papers_bill_medical', /\b(?:hospital|ospital|medical|clinic) bills?\b|\bbills? (?:ng|sa|from the|of the) (?:hospital|ospital|clinic)\b|\bprescriptions?\b|\breseta\b/]
];

/** Words that ask. Not "did you send …", "I will send you …" or "we need time". */
const ASKS =
   /(?<!\b(?:did you|do you|i|we|i'll|we'll|will|i can|we can)(?: also| just)? )\bsend\b|\b(?:re-?send|pa-?send|pa send|paki[ -]?send|i-?send|mag-?send|(?:paki|ipa|i|mag)-?(?:pa)?dala|upload|provide|submit|pahingi)\b|\b(?:need|needs|needed)\b(?! (?:more )?(?:time|help)\b| to (?:check|review|read|look|verify|pay|repay)\b)|\b(?:kailangan|kulang|missing|ulit)\b/;
/** They sent it, or we have it. What is asked comes before such words, or after them with a word of its own. */
const HAVE = /\b(?:thanks?|thank you|salamat|received|got|have your|have the|already have|natanggap|nareceive|na-receive|nakuha|nasa amin)\b/;
/** "Send it again", "the full one": about the paper named before. */
const SAME_AGAIN = /\b(?:again|ulit|re-?send|full|whole|complete|buo|rest|remaining|missing pages?)\b/;
/** Not an ask, up to the next "but" or "just". */
const NOT_ASKED =
   /(?:n't (?:need|send|upload)|\b(?:no (?:more |longer )?need(?:ed)?|nothing (?:is |else |more )*(?:need|needed|missing)|not (?:need|needed|send|missing|upload)|(?:hindi|di)(?: na| mo| po)* (?:kailangan|kulang)|wala(?:ng)?(?: na| nang| pong?)* kulang|huwag|wag))\b.*?(?=\b(?:but|pero|just|instead)\b|$)/g;

const named = (words: string): string[] => PAPERS.filter(([, re]) => re.test(words)).map(([paper]) => paper);

const sentences = (text: string): string[] =>
   text
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      // A list under "Please send:" is one sentence.
      .replace(/:\s*\n+\s*(?:(?:[-•*·]|\d{1,2}[.)])\s*)?/g, ': ')
      .replace(/\n\s*(?:[-•*·]|\d{1,2}[.)])\s*/g, ', ')
      .split(/[.!?]+(?=\s|$)|\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

/** The papers this message asks for, each once. Pure. */
export const papersNamed = (text: string): string[] => {
   const found = new Set<string>();
   for (const sentence of sentences(text.slice(0, 4000))) {
      const [first, ...rest] = sentence.replace(NOT_ASKED, ' ').split(HAVE);
      if (ASKS.test(first)) named(first).forEach((p) => found.add(p));
      for (const part of rest) {
         const at = part.search(ASKS);
         if (at < 0) continue;
         const asked = named(part.slice(at));
         (asked.length || !SAME_AGAIN.test(part.slice(at)) ? asked : named(sentence)).forEach((p) => found.add(p));
      }
   }
   return [...found];
};
