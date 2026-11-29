// Income interview: the reader for messy answers (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 3.9).
// Deterministic, no AI: "12k", "12,000", "₱12 000", "12-15k" (lower end), "dose mil", "kinse mil",
// "mga 12", "15 thou", "1.2k per week"; yes / no / don't know / "same" in Filipino, Bisaya and English;
// payday words; where the money comes from; who lives on it. Only when this cannot read an answer is the
// AI asked (intakeInterviewAi.ts on the server), and the AI only classifies.
// Pure: no imports. The server keeps an identical copy (supabase/functions/_shared/intakeInterviewParse.ts);
// src/test/interviewSync.test.ts checks the text.

export type Per = 'day' | 'week' | 'half' | 'month' | 'year';
export type AmountRead = {
   /** The figure as written, in pesos, for one `per`. A range gives its lower end. */
   php: number;
   per: Per | null;
   /** Pesos a month, or null when the unit has to be asked back ("500" with no day / week / month). */
   monthly: number | null;
   range: boolean;
   approx: boolean;
   /** "mga 12" read as 12,000. */
   assumedK: boolean;
   /** How many separate amounts were in the text. */
   count: number;
   /** "3 months", "6 buwan": a time span named next to the money. */
   months: number | null;
};

/** Working days counted in a month for a daily rate, weeks for a weekly one (both on the low side). */
export const DAYS_A_MONTH = 22;
export const WEEKS_A_MONTH = 4;
export const MAX_AMOUNT = 9_999_999;

export const normalize = (raw: string): string =>
   String(raw ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[’‘`´]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();

/** Nothing to read: empty, or only emoji / punctuation. */
export const isEmojiOnly = (raw: string) => !/[a-z0-9]/i.test(normalize(raw));

// ── number words ────────────────────────────────────────────────────────────────────────────────────
const UNITS: Record<string, number> = {
   // Spanish-derived (how money is said in Tagalog and Bisaya)
   uno: 1,
   dos: 2,
   tres: 3,
   kwatro: 4,
   kuwatro: 4,
   cuatro: 4,
   singko: 5,
   sinko: 5,
   cinco: 5,
   sais: 6,
   seis: 6,
   siyete: 7,
   syete: 7,
   siete: 7,
   otso: 8,
   ocho: 8,
   nuwebe: 9,
   nueve: 9,
   nwebe: 9,
   dyes: 10,
   diyes: 10,
   dies: 10,
   diez: 10,
   onse: 11,
   once: 11,
   dose: 12,
   doce: 12,
   trese: 13,
   trece: 13,
   katorse: 14,
   catorce: 14,
   kinse: 15,
   quince: 15,
   disisais: 16,
   dyesisais: 16,
   disisiyete: 17,
   disisyete: 17,
   disiotso: 18,
   disyotso: 18,
   disinuwebe: 19,
   disinueve: 19,
   // Tagalog
   isa: 1,
   dalawa: 2,
   tatlo: 3,
   apat: 4,
   lima: 5,
   anim: 6,
   pito: 7,
   walo: 8,
   siyam: 9,
   sampu: 10,
   labingisa: 11,
   labindalawa: 12,
   labintatlo: 13,
   labingapat: 14,
   labinlima: 15,
   labinganim: 16,
   labimpito: 17,
   labingwalo: 18,
   labinsiyam: 19,
   // Bisaya
   usa: 1,
   duha: 2,
   tulo: 3,
   upat: 4,
   unom: 6,
   napulo: 10,
   // English
   one: 1,
   two: 2,
   three: 3,
   four: 4,
   five: 5,
   six: 6,
   seven: 7,
   eight: 8,
   nine: 9,
   ten: 10,
   eleven: 11,
   twelve: 12,
   thirteen: 13,
   fourteen: 14,
   fifteen: 15,
   sixteen: 16,
   seventeen: 17,
   eighteen: 18,
   nineteen: 19
};
const TENS: Record<string, number> = {
   bente: 20,
   beinte: 20,
   baynte: 20,
   bainte: 20,
   veinte: 20,
   trenta: 30,
   treinta: 30,
   traynta: 30,
   kwarenta: 40,
   kuwarenta: 40,
   cuarenta: 40,
   singkwenta: 50,
   singkuwenta: 50,
   cincuenta: 50,
   sisenta: 60,
   sesenta: 60,
   sitenta: 70,
   setenta: 70,
   otsenta: 80,
   ochenta: 80,
   nobenta: 90,
   noventa: 90,
   dalawampu: 20,
   tatlumpu: 30,
   apatnapu: 40,
   limampu: 50,
   animnapu: 60,
   pitumpu: 70,
   walumpu: 80,
   siyamnapu: 90,
   kawhaan: 20,
   katloan: 30,
   twenty: 20,
   thirty: 30,
   forty: 40,
   fifty: 50,
   sixty: 60,
   seventy: 70,
   eighty: 80,
   ninety: 90
};
/** A word as a number: the linker is dropped ("sampung" → sampu, "limang" → lima, "isang" → isa). */
const wordNumber = (w: string): { n: number; tens: boolean } | null => {
   for (const c of [w, w.replace(/ng$/, ''), w.replace(/g$/, ''), w.replace(/ng$/, 'n')]) {
      if (c in TENS) return { n: TENS[c], tens: true };
      if (c in UNITS) return { n: UNITS[c], tens: false };
   }
   return null;
};
// Words that are numbers but far more often something else in a sentence.
const NOT_A_NUMBER = /^(isa|isang|may|a|o|usa)$/;

/** "dose mil" → "12 mil", "bente singko mil" → "25 mil", "sampung libo" → "10 libo". */
export const wordsToDigits = (text: string): string => {
   const tokens = text.replace(/-/g, ' - ').split(' ');
   const out: string[] = [];
   for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i].replace(/[.,!?]+$/, '');
      const tail = tokens[i].slice(t.length);
      const first = wordNumber(t.replace(/'t$/, ''));
      if (!first) {
         out.push(tokens[i]);
         continue;
      }
      let n = first.n;
      let used = i;
      if (first.tens) {
         // "bente singko", "bente y singko", "dalawampu't lima", "twenty five", "twenty - five"
         let j = i + 1;
         if (tokens[j] === 'y' || tokens[j] === "'y" || tokens[j] === 'at' || tokens[j] === "'t" || tokens[j] === '-') j += 1;
         const unit = tokens[j] ? wordNumber(tokens[j].replace(/[.,!?]+$/, '')) : null;
         if (unit && !unit.tens && unit.n < 10) {
            n += unit.n;
            used = j;
         }
      }
      const next = (tokens[used + 1] ?? '').replace(/[.,!?]+$/, '');
      // A lone "isa" / "may" is only a number right before a multiplier ("isang libo").
      if (NOT_A_NUMBER.test(t) && !/^(mil|libo|libu|thousand|thou|k|daan|gatos|hundred|ka)$/.test(next)) {
         out.push(tokens[i]);
         continue;
      }
      out.push(`${n}${used === i ? tail : ''}`);
      i = used;
   }
   return out
      .join(' ')
      .replace(/ - /g, '-')
      .replace(/(\d) ka (libo|mil|gatos)/g, '$1 $2');
};

// ── amounts ─────────────────────────────────────────────────────────────────────────────────────────
const PER_PATTERNS: Array<[Per, RegExp]> = [
   [
      'day',
      /(\/ ?(day|araw|adlaw)\b|\b(a|per|kada|kda|every|each|matag|isang|sa isang|one) ?(day|araw|adlaw)\b|\b(daily|arawan|araw-araw|araw araw|adlaw-adlaw|inadlaw)\b)/
   ],
   [
      'week',
      /(\/ ?(week|wk|linggo|semana)\b|\b(a|per|kada|kda|every|each|matag|isang|sa isang|one) ?(week|wk|linggo|semana)\b|\b(weekly|lingguhan|linggo-linggo|linggo linggo|sinemana)\b)/
   ],
   [
      'half',
      /\b(kinsenas|kensenas|cut ?-?off|per payday|kada sahod|kada sweldo|kada suweldo|twice a month|2x a month|every 2 weeks|every two weeks|kada 2 linggo|bi-?weekly|15 days|15 araw|kada 15|every 15|half month|per 15)\b/
   ],
   [
      'month',
      /(\/ ?(month|mo|buwan|bulan)\b|\b(a|per|kada|kda|every|each|matag|isang|sa isang|one) ?(month|buwan|bulan)\b|\b(monthly|buwanan|buwan-buwan|buwan buwan|binulan|kada katapusan)\b)/
   ],
   [
      'year',
      /(\/ ?(year|yr|taon|tuig)\b|\b(a|per|kada|every|each|matag|isang|sa isang|one) ?(year|taon|tuig)\b|\b(yearly|annual|annually|taunan)\b)/
   ]
];
export const perOf = (text: string): Per | null => PER_PATTERNS.find(([, re]) => re.test(text))?.[0] ?? null;
export const toMonthly = (php: number, per: Per): number =>
   Math.round(
      per === 'day' ? php * DAYS_A_MONTH : per === 'week' ? php * WEEKS_A_MONTH : per === 'half' ? php * 2 : per === 'year' ? php / 12 : php
   );

const MULT = '(k|kyaw|kiyaw|kiaw|thousands?|thou|mil|libo|libu|daan|gatos|hundred|m|million|milyon)';
const NUM = '(\\d+(?:\\.\\d+)?)';
const AMOUNT_RE = new RegExp(`${NUM} ?${MULT}?(?![a-z0-9])`, 'g');
const RANGE_RE = new RegExp(
   `${NUM} ?${MULT}?(?![a-z0-9]) ?(?:-|~|to|hanggang|gang|up to|o|or|kun|minsan|sometimes) ?${NUM} ?${MULT}?(?![a-z0-9])`
);
const multiplier = (m: string | undefined) =>
   !m ? 1 : /^(daan|gatos|hundred)$/.test(m) ? 100 : /^(m|million|milyon)$/.test(m) ? 1_000_000 : 1000;
const APPROX =
   /\b(mga|around|about|approx|approximately|halos|siguro|more or less|roughly|mahigit|kulang-kulang|kulang kulang|nasa|estimate|tantsa|tantya|humigit|kapin|hapit)\b|\+-|~|\+/;
const BELOW = /\b(below|under|less than|wala pang|di aabot|hindi aabot|di umaabot|hindi umaabot|kulang sa|mababa sa|ubos sa|not even)\b/;
const TIME_UNIT =
   '(months?|mos?|buwan|bulan|years?|yrs?|taon|tuig|days?|araw|adlaw|weeks?|wks?|linggo|semana|hours?|hrs?|oras|anak|kids?|children|tao|people|persons?|workers?|trabahador|tauhan|beses|times|x)';

/** "3 months", "6 buwan", "tatlong buwan" → 3. */
export const monthsOf = (raw: string): number | null => {
   const t = wordsToDigits(normalize(raw));
   const m = t.match(/(\d{1,2}) ?(months?|mos?|buwan|bulan)\b/);
   if (m) return Number(m[1]);
   const y = t.match(/(\d{1,2}) ?(years?|yrs?|taon|tuig)\b/);
   return y ? Number(y[1]) * 12 : null;
};

/**
 * The money in a messy answer, or null when there is none. A range gives the lower end; "mga 12" is
 * 12,000; a small figure with no day / week / month comes back with monthly = null (ask the unit back).
 */
export const parseAmount = (raw: string): AmountRead | null => {
   let t = normalize(raw);
   if (!t) return null;
   const approx = APPROX.test(t);
   const months = monthsOf(raw);
   // "5-6" is a kind of lender, not an amount.
   t = t.replace(/\b5 ?[-\/] ?6\b/g, ' ');
   let per = perOf(t);
   // Payday dates are not money: "every 15 and 30", "15/30", "15th".
   const dates = /\b(?:every|kada|tuwing|a-?|ika-?)? ?(15|kinse)(?:th)? ?(?:and|at|&|\/|,|ug|-) ?(30|31|katapusan|end)(?:th|st)?\b/;
   if (dates.test(t)) {
      t = t.replace(dates, ' ');
      per = per ?? 'half';
   }
   t = t.replace(/\b\d{1,2}(st|nd|rd|th)\b/g, ' ');
   t = wordsToDigits(t);
   t = t
      .replace(/(php|₱|pesos?|piso)/g, ' ')
      .replace(/\bp ?(?=\d)/g, ' ')
      // thousands separators: "12,000", "12 000", "12.000"
      .replace(/(\d{1,3})((?:[, ]\d{3})+)(?!\d)/g, (_, a: string, b: string) => a + b.replace(/[, ]/g, ''))
      .replace(/\b(\d{1,3})((?:\.\d{3})+)(?!\d)/g, (_, a: string, b: string) => a + b.replace(/\./g, ''))
      // centavos
      .replace(/(\d{3,})\.\d{1,2}(?!\d)/g, '$1')
      // "3 months", "2 anak", "6 days": counts of things, not money
      .replace(new RegExp(`\\d+(?:\\.\\d+)? ?${TIME_UNIT}\\b`, 'g'), ' ')
      .replace(/\s+/g, ' ');

   const value = (n: string, m: string | undefined) => Number(n) * multiplier(m);
   let php: number | null = null;
   let range = false;
   let explicitK = false;
   const r = t.match(RANGE_RE);
   if (r) {
      const [, n1, m1, n2, m2] = r;
      const hi = value(n2, m2);
      // "12-15k": the unit on the second number covers the first.
      const lo = !m1 && m2 && Number(n1) < Number(n2) ? value(n1, m2) : value(n1, m1);
      php = Math.min(lo, hi);
      range = lo !== hi;
      explicitK = Boolean(m1 || m2);
   }
   const all = [...t.matchAll(AMOUNT_RE)].map((m) => ({ v: value(m[1], m[2]), unit: Boolean(m[2]) }));
   if (!all.length) return null;
   if (php == null) {
      php = all[0].v;
      explicitK = all[0].unit;
   }
   let assumedK = false;
   // "mga 12", "12": thousands (never for a daily or weekly rate).
   if (!explicitK && php >= 3 && php <= 99 && (per == null || per === 'month' || per === 'half')) {
      php *= 1000;
      assumedK = true;
   }
   // A rate AND the month's total in one answer ("400 per day, 12200", "10.5k, kinsenas ko 5k"): the total they
   // stated is used, not the rate multiplied out.
   let stated: number | null = null;
   if (!range && (per === 'day' || per === 'week' || per === 'half') && all.length >= 2) {
      const least = per === 'day' ? 10 : per === 'week' ? 3 : 1.5;
      const vals = all.map((x) => x.v).filter((v) => v > 0);
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      if (hi >= 3000 && hi >= least * lo && hi <= 40 * lo) stated = hi;
   }
   php = Math.round(php);
   // "below 10k", "wala pang 10k": an upper limit, so just under it.
   if (BELOW.test(t) && !range && php > 1) php -= 1;
   if (!Number.isFinite(php) || php < 0 || php > MAX_AMOUNT) return null;
   // No unit and too small to be a month's money: the unit is asked back.
   const unclear = per == null && php >= 100 && php < 3000;
   const monthly = stated != null ? Math.round(stated) : unclear ? null : toMonthly(php, per ?? 'month');
   return {
      php: stated != null ? Math.round(stated) : php,
      per: stated != null ? 'month' : per,
      monthly,
      range,
      approx,
      assumedK,
      count: r ? Math.max(1, all.length - 1) : all.length,
      months
   };
};

// ── yes / no / don't know / same ────────────────────────────────────────────────────────────────────
const FILLER = /\b(po|ho|naman|lang|lng|eh|e|nga|yata|kasi|kc|ksi|sir|maam|ma'am|mam|boss|pls|please|thanks|thank you|salamat|ty)\b/g;
/** Lower-cased, fillers and punctuation dropped: what the word lists are matched against. */
export const plain = (raw: string): string =>
   normalize(raw)
      .replace(/[.,!?;:()"]/g, ' ')
      .replace(FILLER, ' ')
      .replace(/\s+/g, ' ')
      .trim();

const DONT_KNOW =
   /\b(di|hindi|hinde|hnd|d|wala|wa|dili|dli) ?(ko|q|ako|akong|kong|ko pa|pa ko)? ?(alam|sure|sigurado|kabalo|matandaan|tanda|maalala|idea)\b|\b(ewan|ambot|idk|dunno|no idea|not sure|unsure|don'?t know|do not know|bahala na|i forgot|nakalimutan|nalimutan|hindi sigurado|di sigurado|cant remember|can'?t remember)\b|🤷/;
const REFUSE =
   /\b(ayoko|ayaw ko|ayaw|ayaw nako|secret|sikreto|private|privacy|rather not|no comment|pass|skip|wag na|huwag na|bakit kailangan|why do you need|none of your|wag mo na|next question)\b|🙅/;
const SAME =
   /\b(same|ganu?n pa ?rin|gano?n pa ?rin|ganu?n din|gano?n din|ganu?n parin|gano?n parin|pareho|parehas|mao gihapon|mao ra gihapon|mao lang gihapon|as before|yung dati|ung dati|katulad ng dati|gaya ng dati|tulad ng dati|ditto|no change|walang pagbabago|walang nagbago|unchanged)\b/;
const YES =
   /^(oo+|o|opo|oho|yes+|yep|yup|yeah|yah|ya|ye|sige|cge|tama|correct|totoo|true|meron|mayroon|mayron|may|naa|naay|mao|ok|okay|oks|sure|syempre|siyempre|of course|akin|mine|aye)\b/;
const NO = /^(hindi|hinde|hnd|di|dili|dli|wala|wla|ala|none|no+|nope|nah|not|negative|zero|0|wa|waley|never|wla pa|wala pa)\b/;

export const isDontKnow = (raw: string) => DONT_KNOW.test(plain(raw)) || /🤷/.test(raw);
export const isRefuse = (raw: string) => REFUSE.test(plain(raw)) || /🙅/.test(raw);
export const isSame = (raw: string) => SAME.test(plain(raw));
/** yes / no, also from a thumbs-up or a cross on its own. Checked after "don't know" ("di ko alam" starts with "di"). */
export const parseYesNo = (raw: string): 'yes' | 'no' | null => {
   if (isDontKnow(raw)) return null;
   const t = plain(raw);
   if (!/[a-z0-9]/.test(t)) return /[👍✅👌💯🙆]/u.test(raw) ? 'yes' : /[👎❌🚫✖]/u.test(raw) ? 'no' : null;
   if (YES.test(t)) return 'yes';
   if (NO.test(t)) return 'no';
   return null;
};

// ── payday ──────────────────────────────────────────────────────────────────────────────────────────
export type PaydayId = 'd1530' | 'end' | 'week' | 'day' | 'changes' | 'project';
export const parsePayday = (raw: string): PaydayId | null => {
   const t = plain(raw);
   if (
      /\b(pabago-?bago|paiba-?iba|iba-?iba|depende|depends|it changes|changes|varies|irregular|walang fixed|no fixed|not fixed|di fixed|hindi fixed|di sigurado|hindi sigurado|pag dumating|kapag may|pag may (order|pumasok|byahe|client|kliyente|trabaho)|kung kailan|pag nabayaran|minsan late|hindi regular|di regular|di pareho|walay tino|usahay)\b/.test(
         t
      )
   )
      return 'changes';
   if (
      /\b(pag ?tapos ng (project|proyekto|trabaho)|end of (the )?(project|contract|job)|per project|kada project|pakyaw|pakyawan|after the project|pagkatapos ng project|by project|lump ?sum|isang bagsakan|isang bigayan)\b/.test(
         t
      )
   )
      return 'project';
   if (
      /\b(kinsenas|kensenas|kinse ?(at|and|ug|\/)? ?(katapusan|trenta|30)|15 ?(th)? ?(and|at|&|\/|,|ug|-) ?(30|31|katapusan|end)(th|st)?|twice a month|2x a month|every 2 weeks|every two weeks|kada 2 linggo|bi-?weekly|cut ?-?off|semi-?monthly)\b/.test(
         t
      )
   )
      return 'd1530';
   if (
      /\b(weekly|lingguhan|linggo-?linggo|kada linggo|kda linggo|every week|per week|sinemana|kada semana|matag semana|tuwing (sabado|biyernes|linggo|lunes)|every (saturday|friday|sunday|monday)|kada (sabado|biyernes))\b/.test(
         t
      )
   )
      return 'week';
   if (/\b(arawan|daily|araw-?araw|kada araw|kda araw|every ?day|per day|adlaw-?adlaw|matag adlaw|inadlaw)\b/.test(t)) return 'day';
   if (
      /\b(katapusan|end of (the )?month|monthly|buwanan|buwan-?buwan|kada buwan|every month|per month|once a month|binulan|matag bulan|a-?30|ika-?30|every 30)\b/.test(
         t
      )
   )
      return 'end';
   return null;
};

// ── where the money comes from, and the kind of work ────────────────────────────────────────────────
export type SourceId = 'job' | 'sell' | 'family' | 'pension' | 'none';
export type WorkKind = 'construction' | 'helper' | 'driver' | 'vendor' | 'office' | 'farm' | 'foreman' | 'other';
const WORK_KINDS: Array<[WorkKind, RegExp]> = [
   ['foreman', /\b(foreman|kapatas|contractor|kontratista|sub-?con|subcontractor|team leader ng construction|lead man|leadman)\b/],
   [
      'construction',
      /\b(construction|konstruksyon|mason|karpintero|carpenter|laborer|labor|peon|welder|tubero|plumber|painter|pintor|steelman|tile setter|electrician|skilled worker|obrero)\b/
   ],
   ['helper', /\b(helper|katulong|kasambahay|yaya|stay-?in|boy|houseboy|labandera|labada|tagalaba|taga-?linis)\b/],
   [
      'driver',
      /\b(driver|drayber|tricycle|trike|jeep|jeepney|grab|angkas|joyride|move ?it|rider|delivery|lalamove|foodpanda|pasada|habal|taxi|truck|pedicab|padyak)\b/
   ],
   [
      'vendor',
      /\b(vendor|tinda|tindahan|nagtitinda|nagtinda|sari-?sari|sari sari|store|benta|nagbebenta|nagbenta|\w*online sell\w*|sell \w+ online|seller|tindera|tindero|resto namin|own a small|small (store|restaurant|business)|ukay|karinderya|carinderia|palengke|buy and sell|paninda|reseller|baligya|namaligya|street food|food cart|lako|naglalako)\b/
   ],
   ['farm', /\b(farmer|magsasaka|mangingisda|fisherman|fisher|bukid|palayan|mag-?uuma|mananagat)\b/],
   [
      'office',
      /\b(office|opisina|bpo|call ?center|agent|clerk|admin|teacher|guro|nurse|guard|security|staff|cashier|kahera|kahero|waiter|waitress|teller|bank|bangko|crew|factory|pabrika|company|kumpanya|kompanya|empleyado|employee|sales ?lady|saleslady|merchandiser|promodiser|encoder|va|virtual assistant|government|lgu|barangay)\b/
   ]
];
export const parseWorkKind = (raw: string): WorkKind | null => WORK_KINDS.find(([, re]) => re.test(plain(raw)))?.[0] ?? null;

export const parseSource = (raw: string): SourceId | null => {
   const t = plain(raw);
   if (
      /\b(walang trabaho|wala akong trabaho|walay trabaho|jobless|unemployed|tambay|estudyante|student|nag-?aaral|wala pa ngayon|nothing right now|walang kita|no income|no work|no job)\b/.test(
         t
      )
   )
      return 'none';
   if (/\b(pension|pensyon|sss|gsis|4ps|ayuda|pantawid|government help|tupad|senior)\b/.test(t)) return 'pension';
   if (
      /\b(padala|remittance|allowance|sustento|ofw|abroad|bigay ng|binibigay ng|galing sa (asawa|anak|magulang|nanay|tatay|kapatid|pamilya|partner|mister|misis)|from my (husband|wife|partner|parents|mother|father|children|son|daughter|family|sister|brother)|(asawa|anak|magulang|nanay|tatay|mister|misis|bana|partner|husband|wife|family|pamilya) (ko|nako|sends|send|ang nagbibigay|ang nagpapadala))\b/.test(
         t
      )
   )
      return 'family';
   const kind = parseWorkKind(raw);
   if (kind === 'vendor') return 'sell';
   if (/\b(negosyo|business|freelance\w*|sideline|raket|self-?employed|sariling|own shop|commission|komisyon|extra extra)\b/.test(t))
      return 'sell';
   // Tricycle drivers and delivery / ride riders earn for themselves (boundary, per trip), not a wage.
   if (
      kind === 'driver' &&
      /\b(sarili|own|boundary|pasada|grab|angkas|joyride|move ?it|lalamove|foodpanda|habal|tricycle|trike|pedicab|padyak|rider)\b/.test(t)
   )
      return 'sell';
   if (kind) return 'job';
   // A bare relative as the whole answer ("asawa", "kuya ko po"): the money comes from them.
   if (
      /^(asawa|mister|misis|anak|mga anak|nanay|tatay|magulang|kuya|ate|kapatid|partner|bana|asawa ko|kuya ko|ate ko|anak ko|nanay ko|tatay ko)$/.test(
         t
      )
   )
      return 'family';
   if (
      /\b(trabaho|work|working|job|employed|sweldo|sahod|suweldo|salary|nagtatrabaho|nagtrabaho|namamasukan|nagtrabaho|amo|employer)\b/.test(
         t
      )
   )
      return 'job';
   return null;
};

// ── who lives on it ─────────────────────────────────────────────────────────────────────────────────
export type HouseholdId = 'me' | 'few' | 'many';
const RELATIVES =
   /\b(asawa|mister|misis|bana|partner|husband|wife|nanay|tatay|mama|papa|mother|father|inahan|amahan|lola|lolo|apo|live-?in|gf|bf|girlfriend|boyfriend)\b/g;
/** People besides them who live on the money: "ako lang" → 0, "asawa at 2 anak" → 3. */
export const parseHousehold = (raw: string): { others: number; id: HouseholdId } | null => {
   // Not plain(): "lang" matters here ("ako lang").
   const t0 = wordsToDigits(
      normalize(raw)
         .replace(/[.,!?;:()"]/g, ' ')
         .replace(/\b(po|ho|naman|sir|maam|ma'am)\b/g, ' ')
         .replace(/\s+/g, ' ')
         .trim()
   );
   // "anak ko 1" → "1 anak".
   const t = t0.replace(/\b(anak|kapatid|apo|kids?)( ko| nako)? (\d{1,2})\b/g, '$3 $1');
   const band = (n: number) => ({ others: n, id: (n <= 0 ? 'me' : n <= 2 ? 'few' : 'many') as HouseholdId });
   let n = 0;
   let found = false;
   for (const m of t.matchAll(
      /(\d{1,2}) ?(na )?(anak|kids?|children|kapatid|siblings?|apo|tao|people|persons?|katao|kami|family members?|miyembro|ka ?tawo|pamangkin)/g
   )) {
      n += Number(m[1]);
      found = true;
   }
   const rel = t.replace(/\d{1,2} ?(na )?(anak|kids?|children|kapatid|siblings?|apo)/g, ' ').match(RELATIVES);
   if (rel) {
      n += new Set(rel).size;
      found = true;
   }
   // "Ako lang" only means alone when nobody else is named ("ako lng at anak ko 1" is two people).
   const ALONE =
      /\b(ako lang|ako ra|ako lng|just me|only me|mag-?isa|myself|me only|sarili ko lang|wala nang iba|walang iba|no one else|nobody|ako ra usa|single)\b/;
   if (!found && (ALONE.test(t) || /^(ako|me|sarili ko)$/.test(t))) return band(0);
   if (!found && /\b(madami|marami|dami|daghan) ?(kami|sila|kaming)?\b|\bbig family\b/.test(t)) return band(3);
   if (!found && /\b(anak ko|mga anak|my kids|my children|pamilya ko|my family|buong pamilya|magulang|parents)\b/.test(t))
      return band(/\b(mga anak|my kids|my children|buong pamilya|my family|pamilya ko)\b/.test(t) ? 3 : 2);
   if (!found) {
      const bare = t.match(/^(\d{1,2})$/);
      if (bare) return band(Number(bare[1]));
      if (parseYesNo(raw) === 'no') return band(0);
      return null;
   }
   // "kami ay 5" counts them too.
   if (/\b\d{1,2} ?(kami|katao kami)\b|\bkami ?(ay|ng)? ?\d/.test(t)) n = Math.max(0, n - 1);
   return band(n);
};

// ── the proof: theirs, and recent? ──────────────────────────────────────────────────────────────────
export type ProofOwnId = 'mine_recent' | 'mine_old' | 'not_mine';
export const parseProofOwn = (raw: string): { id: ProofOwnId; partial?: boolean } | null => {
   const t = plain(raw);
   if (
      /\b(hindi akin|di akin|not mine|sa (asawa|kapatid|nanay|tatay|kaibigan|pinsan|anak|partner|mister|misis|amo|iba) ?(ko)?|someone else|somebody else|ibang tao|iba ang may-?ari|my (husband|wife|friend|sister|brother|mother|father|partner)'?s?|hiniram|borrowed|dili akoa)\b/.test(
         t
      )
   )
      return { id: 'not_mine' };
   if (
      /\b(luma|old|older|matagal na|dati pa|last year|noong isang taon|expired|months ago|buwan na ang nakalipas|hindi na bago|di na bago|karaan|\d+ ?(months?|buwan) ago)\b/.test(
         t
      )
   )
      return { id: 'mine_old' };
   const yn = parseYesNo(raw);
   if (
      yn === 'yes' ||
      /\b(akin|mine|sa akin|akoa|ako yan|ako iyan|pangalan ko|my name|this month|last month|ngayong buwan|nakaraang buwan|bago lang|recent|latest)\b/.test(
         t
      )
   )
      return { id: 'mine_recent' };
   // A bare "no" does not say which part is wrong.
   if (yn === 'no') return { id: 'not_mine', partial: true };
   return null;
};

// ── said ≠ shown ────────────────────────────────────────────────────────────────────────────────────
export type GapId = 'proof_right' | 'sales' | 'cash' | 'other_account';
export const parseGap = (raw: string): GapId | null => {
   const t = plain(raw);
   if (
      /\b(benta|sales|gross|kita ng tindahan|puhunan|capital|bago ang gastos|before costs|before expenses|hindi pa bawas|di pa bawas|total na benta|halin)\b/.test(
         t
      )
   )
      return 'sales';
   if (
      /\b(ibang account|another account|other account|ibang app|another app|other app|ibang gcash|ibang bangko|maya|seabank|bdo|bpi|landbank|metrobank|unionbank|gotyme|bank account|sa bangko|other bank|lain nga account)\b/.test(
         t
      )
   )
      return 'other_account';
   if (/\b(cash|kaliwaan|inaabot|abot lang|hand to hand|tip|tips|hindi dumadaan|di dumadaan|on hand|personal na binibigay|kamay)\b/.test(t))
      return 'cash';
   if (
      /\b(tama ang (patunay|proof|papel)|proof is right|the proof is right|tama yung (nasa )?(papel|proof|payslip)|yung nasa (papel|proof|payslip)|nagkamali ako|mali ako|mali ang sinabi ko|my mistake|i was wrong|sundin ang (papel|proof))\b/.test(
         t
      )
   )
      return 'proof_right';
   return null;
};

// ── answers to a "this does not add up" follow-up ───────────────────────────────────────────────────
export type FollowRead = { id: string; months?: number };
/** Words that settle a follow-up, whatever its exact options: a team, more months, sales, cash, daily pay. */
export const parseFollow = (raw: string): FollowRead | null => {
   const t = wordsToDigits(plain(raw));
   if (
      /\b(foreman|kapatas|contractor|kontratista|team|grupo|tauhan|tao ko|mga tao|workers|trabahador|mga kasama|pinapasweldo|pinapasahod|i pay (my|the|\d)|binabayaran ko|pambayad sa|sweldo nila|sahod nila|para sa lahat|for everyone|for all of us|hati-?hati|hatian)\b/.test(
         t
      )
   )
      return { id: 'team' };
   if (
      /\b(utang|loan|hiniram|bigay|regalo|gift|benta ng (lupa|motor|bahay|gamit)|sold my|nabenta|hindi sweldo|not my pay|not salary|di ko sweldo|padala|remittance)\b/.test(
         t
      )
   )
      return { id: 'not_pay' };
   const months = monthsOf(raw);
   if (months != null && months >= 1 && months <= 36) return { id: 'months', months };
   if (/\b(benta|sales|gross|puhunan|capital|halin)\b/.test(t)) return { id: 'sales' };
   if (/\b(naiiwan|natitira|tubo|profit|net|take home|take-home|kita ko na|ganansya)\b/.test(t)) return { id: 'keep' };
   if (/\b(arawan|daily|araw-?araw|kada araw|weekly|lingguhan|kada linggo|adlaw-?adlaw)\b/.test(t)) return { id: 'daily' };
   if (/\b(isang bagsakan|pag ?tapos ng project|end of (the )?project|pakyaw|lump ?sum|once at the end|sa dulo)\b/.test(t))
      return { id: 'worker_lump' };
   if (/\b(ibang lugar|another place|other place|dalawa ang trabaho|two jobs|2 jobs|part-?time din|sideline)\b/.test(t))
      return { id: 'other_place' };
   const bare = t.match(/^(\d{1,2})$/);
   if (bare) return { id: 'months', months: Number(bare[1]) };
   return null;
};

// ── a typed answer that looks pasted from an AI tool ────────────────────────────────────────────────
/**
 * Long, polished, and typed faster than a thumb can: the answer is kept but tagged, and never counts as
 * more than "said". `ms` = time from the card opening to the send (null when unknown).
 */
export const looksPasted = (raw: string, ms: number | null = null): boolean => {
   const text = String(raw ?? '').trim();
   if (text.length < 160) return false;
   const markers =
      /\b(as a|i am writing|furthermore|moreover|in addition|additionally|rest assured|i would like to|i am committed|financial obligations|consistently|ensure timely|in conclusion|thank you for considering|responsibly|i hereby|kindly consider|i assure you)\b/i;
   const tooFast = ms != null && ms > 0 && text.length / (ms / 1000) > 12;
   const polished = /[;—]/.test(text) || (text.match(/[.!?]\s+[A-Z]/g) ?? []).length >= 3;
   return tooFast || markers.test(text) || (text.length > 320 && polished);
};

/** A numbered reply on Messenger: "2", "2.", "#2", or the option's own words. Index from 0, or null. */
export const parseOptionPick = (raw: string, labels: readonly string[]): number | null => {
   const t = normalize(raw).replace(/[.)#]/g, '').trim();
   const m = t.match(/^(\d{1,2})$/);
   if (m) {
      const n = Number(m[1]);
      return n >= 1 && n <= labels.length ? n - 1 : null;
   }
   const p = plain(raw);
   const at = labels.findIndex((l) => plain(l) === p || (p.length >= 4 && plain(l).startsWith(p)));
   return at >= 0 ? at : null;
};
