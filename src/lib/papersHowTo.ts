// Which guide a fix card opens, at which step, with which words. One guide per kind of paper: the money histories by app
// (the steps are the table's own, @/lib/statement/howto), and payslips, earnings, bills, GScore and passwords (@/lib/paperGuides).
// - the step that fixes what was wrong is open, with the days or the month this person still has to send;
// - the app is never asked when the paper said it. Else they pick once, and later guides open on it (guidePick);
// - an app whose way in we could not confirm gets the plain steps and "Still stuck? …": never a menu name we are not sure of.
// Pure, but for guidePick / saveGuidePick. The card: @/components/papersGuide/AppGuide.
import { daysWords, type FaultPaper, nextSlip, paperApp, type PaperFault, shortHistoryDays } from '@/lib/paperFaults';
import {
   EARNING_WAYS,
   type GuideFix,
   type GuideKind,
   type GuidePicName,
   OTHER_GUIDES,
   type OtherGuide,
   type OtherGuideId,
   type OtherStep,
   PAYSLIP_WAYS
} from '@/lib/paperGuides';
import { guideFor } from '@/lib/papersGuide';
import { dayMonthOf, type PapersLanguage, SAW_APPS, type SawApp } from '@/lib/papersStep';
import { HOWTO, type HowToRoute, type HowToStep, type ProviderId } from '@/lib/statement/howto';
import { type DayRange, lastMonthTo, rangeWords } from '@/lib/twoMonths';

export type GuideStep = {
   pic: GuidePicName;
   text: string;
   /** The step that fixes what was wrong: shown open. */
   fix: boolean;
   /** Only on the fix step: what the same screen asks before it, or how to do it right this time. */
   first?: string;
   /** A screenshot in an app we do not know: the card shows which two buttons to press. */
   press?: true;
   /** The file is in an email: the card shows how to save it on this phone. */
   save?: true;
   /** One short line per app or company. */
   lines?: string[];
   /** Only on the last step: the guide's own note (how long the email takes). */
   note?: string;
};
/** A money history of one app ('other' = an app we have no name for), or one of the other guides. */
export type GuideId = SawApp | 'other' | OtherGuideId;
export type AppGuideSpec = {
   id: GuideId;
   kind: GuideKind;
   name: string;
   /** The app's logo, else the picture of the kind. */
   logo: string | null;
   steps: GuideStep[];
   /** Ways to choose from: no numbers. */
   loose: boolean;
   /** The plain steps: "Still stuck? …" goes under them. */
   plain: boolean;
   /** A money history: which way this is. */
   way?: GuideWay;
   /** The other way there is, a tap away. */
   other?: GuideWay;
   /** The PDF way is one file for all the days (else one a month). */
   oneFile?: boolean;
   /** What the one button does: send · go back to the password box. */
   button: 'send' | 'password';
};
export type GuideWay = 'pdf' | 'shots';
export type PickGroup = 'app' | 'payslip' | 'earnings';
export type PickId = SawApp | 'other' | (typeof PAYSLIP_WAYS)[number] | (typeof EARNING_WAYS)[number];
/** What the link opens: the question which one, or the guide. `asked` = they told us which one, so it can be changed. */
export type GuideOpen =
   | { pick: PickGroup; guide?: undefined; asked?: undefined }
   | { guide: AppGuideSpec; asked: PickGroup | null; pick?: undefined };

/** The app's id in the how-to table: MariBank still has its old name there. */
export const howToId = (app: SawApp | 'other'): ProviderId => (app === 'maribank' ? 'seabank' : app);
export const appLogo = (app: SawApp): string => `/bank-logos/${app}.webp`;
export const GUIDE_APPS = Object.keys(SAW_APPS) as SawApp[];
export const guidePicture = (name: GuidePicName): string => `/papers-guides/${name}.webp`;

// ── words with the days in them ─────────────────────────────────────────────────────────────────────────────────────
/** "Pick the dates: 30 days" → "Pick 15 Dec to today". A step that names no days comes back unchanged. Pure. */
export function stepWithDays(text: string, range: DayRange, today: string, lang: PapersLanguage): string {
   const days = rangeWords(range, today, lang);
   const from = dayMonthOf(range.from);
   return lang === 'fil'
      ? text
           .replace(/Piliin ang petsa: (?:huling )?30 araw/, `Piliin ang ${days}`) // FIL: native check
           .replace(/hanggang makita ang 30 araw/, `hanggang makita ang ${from}`) // FIL: native check
           .replace(/ng huling 30 araw/, `mula ${days}`) // FIL: native check
           .replace(/para sa 30 araw/, `para sa ${days}`) // FIL: native check
      : text
           .replace(/Pick the dates: (?:last )?30 days/, `Pick ${days}`)
           .replace(/until you see 30 days/, `until you see ${from}`)
           .replace(/for the last 30 days/, `from ${days}`)
           .replace(/for 30 days/, `for ${days}`);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const monthsWords = (from: number, to: number, lang: PapersLanguage) =>
   Array.from({ length: to - from + 1 }, (_, i) => MONTHS[(((from + i) % 12) + 12) % 12]).join(lang === 'fil' ? ' at ' : ' and ');

type Days = { ranges: DayRange[]; today: string; rest: boolean };
/**
 * The month (or two) to pick in an app that only makes whole-month statements, or null: the days they still have to send are
 * not in a finished month, so it has to be screenshots. Pure.
 */
export function monthsToPick(paper: Pick<FaultPaper, 'id' | 'from'>, days: Days, lang: PapersLanguage): string | null {
   const now = monthIndex(days.today);
   if (days.rest) {
      const [first, last] = [days.ranges[0], days.ranges[days.ranges.length - 1]];
      return monthIndex(last.to) < now ? monthsWords(monthIndex(first.from), monthIndex(last.to), lang) : null;
   }
   // "All of last month" is enough for the history, two of them when two months are asked; never for where the pay arrives.
   return paper.id === 'papers_history' ? monthsWords(now - (paper.from ? 2 : 1), now - 1, lang) : null;
}

// ── which guide, for which mistake ──────────────────────────────────────────────────────────────────────────────────
/**
 * What the guide has to fix. shots = it is about screenshots: an app with a PDF still opens on the PDF, from its first step, and
 * the screenshots way says what to fix; only = never the PDF (they could not open it); other = the account they sent from is not
 * the one we need; top = the screenshots, from their first step (they started below the top of the list): the PDF stays a tap away.
 */
type Plan = { fix: GuideFix; shots?: true; only?: true; other?: true; top?: true };

/** A money history. Null = no guide: write to us. Pure. */
function historyPlan(paper: Pick<FaultPaper, 'id'>, { code, variant }: Pick<PaperFault, 'code' | 'variant'>): Plan | null {
   switch (code) {
      case 'short_history':
         if (variant === 'middle') return { fix: 'list', top: true };
         if (variant === 'pages') return { fix: 'file' };
         return variant === 'one_screen' ? { fix: 'end', shots: true } : { fix: 'dates' };
      case 'old_history':
         // Nothing newer in that account: the guide asks which one they use now.
         return variant === 'quiet' ? { fix: 'list', other: true } : { fix: 'dates' };
      case 'cut_off':
         return variant === 'top' ? { fix: 'whole', shots: true } : { fix: 'file' };
      case 'unreadable':
         return { fix: 'clear', shots: true, ...(variant === 'file' ? { only: true as const } : {}) };
      case 'locked_pdf':
         return variant === 'give_up' ? { fix: 'whole', shots: true, only: true } : { fix: 'password' };
      case 'no_money':
         // The right account, only its front page.
         return variant === 'summary' ? { fix: 'file' } : { fix: 'list', other: true };
      case 'wrong_paper':
         if (variant === 'home_screen') return { fix: 'list', shots: true };
         return paper.id === 'papers_pay_lands' && variant !== 'other_name' ? { fix: 'list', other: true } : { fix: 'list' };
      case 'garbled_print':
         return null;
      default:
         return { fix: 'dates' };
   }
}

/** Every other paper: which step fixes it. Pure. */
function otherFix({ code, variant }: Pick<PaperFault, 'code' | 'variant'>): GuideFix {
   switch (code) {
      case 'short_earnings':
         return variant === 'orders' ? 'list' : 'dates';
      case 'half_month':
      case 'short_history':
         return 'dates';
      case 'old_history':
         return 'newest';
      case 'cut_off':
         return variant === 'plain' || variant === 'pages' ? 'file' : 'whole';
      case 'unreadable':
         return ({ blur: 'still', dark: 'light', small: 'close', file: 'file' } as Partial<Record<string, GuideFix>>)[variant] ?? 'clear';
      case 'locked_pdf':
         return variant === 'give_up' ? 'clear' : 'password';
      default:
         return 'list';
   }
}

/** "16 to 31 Dec", "the other weeks of December", "December": the half they still have to send. Null = we do not know. Pure. */
export function otherHalf(paper: Pick<FaultPaper, 'saw'>, variant: PaperFault['variant'], lang: PapersLanguage): string | null {
   const first = paper.saw?.slips?.[0];
   if (!first) return null;
   const fil = lang === 'fil';
   const month = MONTHS[Number(first.from.slice(5, 7)) - 1];
   const last = new Date(Date.UTC(Number(first.from.slice(0, 4)), Number(first.from.slice(5, 7)), 0)).getUTCDate();
   const days = (a: number, b: number) => `${a} ${fil ? 'hanggang' : 'to'} ${b} ${month.slice(0, 3)}`; // FIL: native check
   switch (variant) {
      case 'first_half':
         return days(Number(first.to.slice(8, 10)) + 1, last);
      case 'second_half':
         return days(1, Number(first.from.slice(8, 10)) - 1);
      case 'weekly':
         return fil ? `ibang linggo ng ${month}` : `the other weeks of ${month}`; // FIL: native check
      case 'same':
         return fil ? `ibang kalahati ng ${month}` : `the other half of ${month}`; // FIL: native check
      default:
         return null;
   }
}

/** "October and November": the months of earnings before the ones they sent. Null = we do not know. Pure. */
export function monthsBefore(paper: Pick<FaultPaper, 'saw'>, lang: PapersLanguage): string | null {
   const { from, to } = paper.saw ?? {};
   if (!from || !to || from > to) return null;
   const [first, last] = [monthIndex(from), monthIndex(to)];
   return last - first <= 1 ? monthsWords(last - 2, first - 1, lang) : null;
}

// ── the guides ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** On the fix step, how to do it right this time. */
const DO_IT_RIGHT: Partial<Record<GuideFix, Record<PapersLanguage, string>>> = {
   end: { en: 'Scroll down to the end of the list', fil: 'Mag-scroll hanggang dulo ng listahan' }, // FIL: native check
   whole: { en: 'The whole screen, with the dates', fil: 'Buong screen, kita ang mga petsa' }, // FIL: native check
   clear: { en: 'Not a photo of the screen', fil: 'Huwag kunan ng photo ang screen' }, // FIL: native check
   // The file was the way out of a cut-off page, and this app makes none.
   file: { en: 'The whole screen, nothing cut off', fil: 'Buong screen, walang putol' } // FIL: native check
};

/**
 * Two steps in a row on the same kind of screen are one line, so a guide is at most four. The PDF way keeps the table's own steps
 * (at most five): one thing to do in each. Pure.
 */
const joined = (steps: readonly HowToStep[], lang: PapersLanguage, own: boolean): Array<{ pic: GuidePicName; text: string }> => {
   if (own) return steps.map((s) => ({ pic: s.pic, text: s[lang] }));
   const out: Array<{ pic: GuidePicName; text: string }> = [];
   for (const step of steps) {
      const last = out[out.length - 1];
      if (last && last.pic === step.pic) last.text = `${last.text}. ${step[lang]}`;
      else out.push({ pic: step.pic, text: step[lang] });
   }
   // Still five: opening the app and its first menu are one line.
   if (out.length > 4) out.splice(0, 2, { pic: out[1].pic, text: `${out[0].text}. ${out[1].text}` });
   return out;
};

/** The PDF comes by email: the step where they have it open and must save it. */
const EMAIL_STEP: Partial<Record<SawApp, GuidePicName>> = { gcash: 'file', gotyme: 'mail' };
/** The password of an app's PDF, on its last step. GoTyme's is in its own step. */
const PDF_PASSWORD: Partial<Record<SawApp, Record<PapersLanguage, string>>> = {
   gcash: {
      en: 'Password: surname + last 4 numbers of your mobile, like delacruz1234',
      fil: 'Password: apelyido + huling 4 na numero ng mobile mo, gaya ng delacruz1234' // FIL: native check
   },
   metrobank: {
      en: 'Password: last 4 digits of your account + birthday, like 123401Jun2001',
      fil: 'Password: huling 4 na numero ng account + birthday, gaya ng 123401Jun2001' // FIL: native check
   }
};

const fileRoute = (app: SawApp | 'other'): HowToRoute | null =>
   (HOWTO[howToId(app)].routes as readonly HowToRoute[]).find((r) => r.verified && r.output !== 'screenshots') ?? null;
/** All the days again, for an app that only makes whole-month files: a full last month is enough by itself. */
const wholeAsk = (now: Date): Days => {
   const month = lastMonthTo(now);
   return { ranges: [month], today: month.to, rest: false };
};
/** Can this app make the PDF for this ask? one = one file, two = one a month, null = no. Pure. */
export function hasPdf(app: SawApp | 'other', paper: Pick<FaultPaper, 'id' | 'from'>, now = new Date()): 'one' | 'two' | null {
   const route = fileRoute(app);
   if (!route) return null;
   if (!route.by_month) return 'one';
   if (!monthsToPick(paper, wholeAsk(now), 'en')) return null;
   return paper.from ? 'two' : 'one';
}

const FIX_PICS: Partial<Record<GuideFix, readonly GuidePicName[]>> = {
   dates: ['range'],
   end: ['range', 'shot'],
   list: ['menu'],
   file: ['file'],
   whole: ['shot'],
   clear: ['shot']
};

/** One app's history. The file way unless the fix is about screenshots; only a way we could confirm, else the plain steps. Pure. */
export function historyGuide(
   app: SawApp | 'other',
   plan: Plan,
   paper: FaultPaper,
   lang: PapersLanguage,
   now = new Date(),
   days: Days = shortHistoryDays(paper, now),
   way?: GuideWay | 'easier'
): AppGuideSpec {
   const provider = HOWTO[howToId(app)];
   const own: readonly HowToRoute[] = provider.routes;
   const pdf = hasPdf(app, paper, now);
   const asked = way === 'pdf' || way === 'easier';
   const months = monthsToPick(paper, days, lang) ?? (asked ? monthsToPick(paper, wholeAsk(now), lang) : null);
   const file = fileRoute(app);
   const shots = own.find((r) => r.verified && r.output === 'screenshots') ?? null;
   const wants = way ? way !== 'shots' : !plan.only && !plan.top;
   const route = wants && file && !(file.by_month && !months) ? file : shots;
   const isPdf = route !== null && route === file;
   // The mistake was in the screenshots, or they never made this PDF: from its first step.
   const fromStart = (isPdf && (way === 'easier' || plan.shots === true)) || (!isPdf && plan.top === true);
   const range = { from: days.ranges[0].from, to: days.ranges[days.ranges.length - 1].to };
   const lines = joined((route ?? HOWTO.other.routes[0]).steps, lang, isPdf).map((s) => ({
      ...s,
      // "Use the PDF": how to save it is said under it (EMAIL_STEP).
      text: stepWithDays(s.text, range, days.today, lang).replace(/\. (?:Use the PDF|Gamitin ang PDF)$/, ''),
      ...(!route && s.pic === 'shot' ? { press: true as const } : {})
   }));
   // The plain steps still name the app when we know it.
   if (!route && app !== 'other') lines[0].text = lang === 'fil' ? `Buksan ang ${SAW_APPS[app]}` : `Open ${SAW_APPS[app]}`; // FIL: native check
   if (route?.by_month && months)
      for (const line of lines)
         line.text = line.text.replace('Pick the month', `Pick ${months}`).replace('Piliin ang buwan', `Piliin ang ${months}`); // FIL: native check

   const at = (pics: readonly GuidePicName[]) => pics.map((p) => lines.findIndex((s) => s.pic === p)).find((i) => i >= 0);
   // No screen for it in this way (screenshots have no dates to pick, some files neither): the step that carries the days.
   const fixAt = fromStart ? 0 : (at(FIX_PICS[plan.fix] ?? []) ?? at(['shot', 'file']) ?? 0);
   const noDates = !fromStart && plan.fix === 'dates' && lines[fixAt].pic === 'file';
   const note = (route ?? own.find((r) => r.note))?.note?.[lang];
   // "The email can take a few minutes" belongs to the step after which they wait for it.
   const wait = app === 'gcash' && isPdf ? lines.findIndex((s) => s.pic === 'mail') : -1;
   const noteAt = wait >= 0 ? wait : lines.length - 1;
   const steps = lines.map((s, i): GuideStep => {
      const last = i === lines.length - 1;
      const password = app === 'other' ? undefined : PDF_PASSWORD[app]?.[lang];
      const end = {
         ...(isPdf && app !== 'other' && EMAIL_STEP[app] === s.pic ? { save: true as const } : {}),
         ...(last && isPdf && password ? { lines: [password] } : {}),
         ...(i === noteAt && note && (route?.output !== 'screenshots' || !route) ? { note } : {})
      };
      if (fromStart && i === 0) return { ...s, fix: true, ...end };
      if (i !== fixAt) return { ...s, fix: false, ...end };
      if (noDates) {
         const ask = rangeWords(range, days.today, lang);
         const asks = lang === 'fil' ? `Kung may petsa: ${ask}` : `If it asks for dates: ${ask}`; // FIL: native check
         return { ...s, fix: true, ...end, lines: [asks, ...(end.lines ?? [])] };
      }
      const said = s.pic === 'shot' ? DO_IT_RIGHT[plan.fix]?.[lang] : undefined;
      if (said) return { ...s, first: said, fix: true, ...end };
      if (plan.fix === 'list') return { ...s, fix: true, ...end };
      // "Tap Continue. Pick November. Tap Generate": the days are the big line, the rest stays around it.
      const parts = s.text.split('. ');
      const picks = parts.findIndex((t) => /^(Pick|Piliin)/.test(t));
      const big = picks >= 0 ? picks : parts.length - 1;
      return {
         ...s,
         text: parts[big],
         fix: true,
         ...(big > 0 ? { first: parts.slice(0, big).join('. ') } : {}),
         ...(big < parts.length - 1 ? { lines: [parts.slice(big + 1).join('. ')] } : {}),
         ...end
      };
   });
   return {
      id: app,
      kind: 'history',
      name: app === 'other' ? APP_GUIDE_COPY[lang].otherApp : SAW_APPS[app],
      logo: app === 'other' ? null : appLogo(app),
      steps,
      loose: false,
      plain: route === null,
      way: isPdf ? 'pdf' : 'shots',
      ...(isPdf
         ? { other: 'shots' as const, oneFile: pdf !== 'two' }
         : pdf && !plan.only
           ? { other: 'pdf' as const, oneFile: pdf === 'one' }
           : {}),
      button: 'send'
   };
}

/** The GCash PDF, open at its dates: for an ask that is not a paper row and brings its own days (/proof, "Web Pay"). Pure. */
export const gcashPdfGuide = (days: Omit<Days, 'rest'>, lang: PapersLanguage): AppGuideSpec =>
   historyGuide('gcash', { fix: 'dates' }, { id: 'papers_history', code: null, days: null }, lang, undefined, { ...days, rest: false });

/** A payslip, earnings, bill, GScore or password guide, open at the step for `fix`; `what` = the days or month, when known. Pure. */
export function otherGuide(
   id: OtherGuideId,
   fix: GuideFix,
   what: string | null,
   lang: PapersLanguage,
   logo: string | null = null
): AppGuideSpec {
   const guide: OtherGuide = OTHER_GUIDES[id];
   const sure = !guide.menus || guide.menus === 'official' || guide.menus === 'two_sources' || guide.menus === 'phone';
   const steps: readonly OtherStep[] = guide.steps;
   const found = steps.findIndex((s) => s.fixes?.includes(fix));
   // Nothing in it answers this mistake: the first step, but never one of several ways to choose from.
   const fixAt =
      found >= 0
         ? found
         : guide.loose
           ? -1
           : fix === 'newest'
             ? Math.max(
                  0,
                  steps.findIndex((s) => s.fixes?.includes('dates'))
               )
             : 0;
   return {
      id,
      kind: guide.kind,
      name: guide.name[lang],
      logo,
      steps: steps.map((s, i) => ({
         pic: s.pic,
         text: what && s.known ? s.known[lang].replace('{what}', what) : s[lang],
         fix: i === fixAt,
         ...(s.press ? { press: true as const } : {}),
         ...(sure && s.lines ? { lines: s.lines.map((l) => l[lang]) } : {}),
         ...(guide.note && i === steps.length - 1 ? { note: guide.note[lang] } : {})
      })),
      loose: guide.loose === true,
      plain: !sure,
      button: fix === 'password' ? 'password' : 'send'
   };
}

const isPick = <T extends string>(list: readonly T[], v: string | null | undefined): v is T =>
   (list as readonly (string | null | undefined)[]).includes(v);

/**
 * What the fix card's link opens, or null (a paper we cannot use: write to us). picks = what they told us before; choosing =
 * they tapped "Change", or have not said it yet for this mistake. Pure.
 */
export function openGuide(
   paper: FaultPaper,
   fault: Pick<PaperFault, 'code' | 'variant'>,
   lang: PapersLanguage,
   picks: Partial<Record<PickGroup, PickId>> = {},
   now = new Date(),
   /** Their own tap: the other way, or "Easier: get the PDF" on the card (from its first step). */
   way?: GuideWay | 'easier'
): GuideOpen | null {
   if (fault.code === 'garbled_print') return null;
   if (paper.id === 'papers_history' || paper.id === 'papers_pay_lands') {
      const plan = historyPlan(paper, fault);
      if (!plan) return null;
      const seen = paperApp(paper);
      const told = picks.app === 'other' || isPick(GUIDE_APPS, picks.app) ? picks.app : null;
      const known = plan.other ? null : seen;
      // The account they sent is not the one we need: what they told us before counts only when it is another one.
      const app = known ?? (plan.other && told === seen ? null : told);
      if (!app) return { pick: 'app' };
      const asked = known ? null : ('app' as const);
      if (plan.fix !== 'password') return { guide: historyGuide(app, plan, paper, lang, now, undefined, way), asked };
      const id = app === 'gcash' ? 'pdf_gcash' : app === 'metrobank' ? 'pdf_metrobank' : 'pdf_bank';
      return { guide: otherGuide(id, 'password', null, lang, app === 'other' ? null : appLogo(app)), asked };
   }
   const fix = otherFix(fault);
   if (fix === 'password') return { guide: otherGuide('pdf_bank', fix, null, lang), asked: null };
   if (paper.id === 'papers_electric') return { guide: otherGuide('bill_electric', fix, null, lang), asked: null };
   if (paper.id === 'papers_bill')
      return { guide: otherGuide(paper.kind === 'medical' ? 'bill_medical' : 'bill_other', fix, null, lang), asked: null };
   if (paper.id === 'papers_gscore') return { guide: otherGuide('gscore', fix, null, lang, appLogo('gcash')), asked: null };

   if (guideFor({ id: paper.id, label: paper.label ?? '' }) === 'earnings') {
      if (!isPick(EARNING_WAYS, picks.earnings)) return { pick: 'earnings' };
      // "Send this month's earnings": old ones are fixed at the dates too.
      const what = fault.code === 'short_earnings' ? monthsBefore(paper, lang) : fault.code === 'old_history' ? thisMonth(lang) : null;
      return { guide: otherGuide(picks.earnings, fix === 'newest' ? 'dates' : fix, what, lang), asked: 'earnings' };
   }
   if (fault.code === 'half_month') {
      // Several employers: the one that is missing of the job they have now, when the row names it.
      const next = fault.variant === 'employers' ? nextSlip(paper) : null;
      const what = next ? daysWords(next, lang === 'fil') : otherHalf(paper, fault.variant, lang);
      return { guide: otherGuide('payslip_halves', 'dates', what, lang), asked: null };
   }
   // The card already says how it came: a photo of a paper, or a photo of a screen.
   if (fault.variant === 'corners' || fault.variant === 'covered' || fix === 'still' || fix === 'light' || fix === 'close')
      return { guide: otherGuide('payslip_paper', fix, null, lang), asked: null };
   if (fault.variant === 'glare' || fault.variant === 'low_res' || fault.variant === 'give_up')
      return { guide: otherGuide('payslip_site', 'clear', null, lang), asked: null };
   if (!isPick(PAYSLIP_WAYS, picks.payslip)) return { pick: 'payslip' };
   return { guide: otherGuide(picks.payslip, fix, null, lang), asked: 'payslip' };
}
/** For "Pick {what}". FIL: native check */
const thisMonth = (lang: PapersLanguage) => (lang === 'fil' ? 'buwang ito' : 'this month');

// ── what they told us, kept on this phone for this person ───────────────────────────────────────────────────────────
const PICK_KEY = (person: string, group: PickGroup) => `papers_guide_pick:${group}:${person}`;
const GROUPS: readonly PickGroup[] = ['app', 'payslip', 'earnings'];
const allowed = (group: PickGroup): readonly string[] =>
   group === 'app' ? [...GUIDE_APPS, 'other'] : group === 'payslip' ? PAYSLIP_WAYS : EARNING_WAYS;
export function guidePicks(person: string | null | undefined): Partial<Record<PickGroup, PickId>> {
   if (!person) return {};
   const out: Partial<Record<PickGroup, PickId>> = {};
   try {
      for (const group of GROUPS) {
         const saved = window.localStorage.getItem(PICK_KEY(person, group));
         if (saved && allowed(group).includes(saved)) out[group] = saved as PickId;
      }
   } catch {
      // Storage blocked (private mode, in-app browsers): they pick again next time.
   }
   return out;
}
export function saveGuidePick(person: string | null | undefined, group: PickGroup, id: PickId): void {
   if (!person) return;
   try {
      window.localStorage.setItem(PICK_KEY(person, group), id);
   } catch {
      // Storage blocked: it holds until the page closes.
   }
}

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export const APP_GUIDE_COPY = {
   en: {
      from: (app: string) => `How to get it from ${app}`,
      password: 'Where is the password?',
      now: 'Send it now',
      saved: 'You can leave this page. Your request is saved. Open Moodeng again to go on.',
      type: 'Type it now',
      back: 'Back',
      change: 'Change',
      press: {
         android: 'Press these two buttons at the same time: power and volume down.',
         iphone: 'Press these two buttons at the same time: side button and volume up.'
      },
      phone: { android: 'Android?', iphone: 'iPhone?' },
      save: {
         android: 'Tap the download arrow on the PDF.',
         iphone: 'Tap the PDF, then Share, then Save to Files.'
      },
      best: { one: 'Best: one file. Nothing gets skipped.', two: 'Best: one file a month. Nothing gets skipped.' },
      way: { shots: 'Or take screenshots: every screen, no skipping', pdf: 'Better: get the PDF. Nothing gets skipped' },
      otherApp: 'Another app',
      ask: { app: 'Which app does your money come into?', payslip: 'How do you get your payslip?', earnings: 'How do you earn?' },
      ways: {
         payslip_email: 'By email',
         payslip_site: 'On a site or app',
         payslip_paper: 'On paper',
         payslip_none: 'I don’t get one',
         earn_rider: 'Rider or driver',
         earn_seller: 'Online seller',
         earn_freelance: 'Freelance',
         earn_own: 'My own sales'
      },
      stuck: 'Still stuck? Reply in our Messenger chat. A person will help.'
   },
   // FIL: native check
   fil: {
      from: (app: string) => `Paano ito kunin sa ${app}`,
      password: 'Nasaan ang password?',
      now: 'I-send na ngayon',
      saved: 'Puwede kang umalis dito. Naka-save ang request mo. Buksan ulit ang Moodeng para ituloy.', // FIL: native check
      type: 'I-type na ngayon',
      back: 'Bumalik',
      change: 'Palitan',
      press: {
         android: 'Sabay pindutin ang dalawang button na ito: power at volume down.',
         iphone: 'Sabay pindutin ang dalawang button na ito: side button at volume up.'
      },
      phone: { android: 'Android?', iphone: 'iPhone?' },
      save: {
         android: 'I-tap ang download arrow sa PDF.',
         iphone: 'I-tap ang PDF, tapos Share, tapos Save to Files.'
      },
      best: {
         one: 'Pinakasigurado: isang file, walang kulang.',
         two: 'Pinakasigurado: isang file bawat buwan.'
      },
      way: { shots: 'O screenshots: bawat screen, walang laktaw', pdf: 'Mas maganda: ang PDF. Walang kulang' },
      otherApp: 'Ibang app',
      ask: {
         app: 'Saang app pumapasok ang pera mo?',
         payslip: 'Paano mo nakukuha ang payslip mo?',
         earnings: 'Paano ka kumikita?'
      },
      ways: {
         payslip_email: 'Sa email',
         payslip_site: 'Sa site o app',
         payslip_paper: 'Sa papel',
         payslip_none: 'Wala akong payslip',
         earn_rider: 'Rider o driver',
         earn_seller: 'Online seller',
         earn_freelance: 'Freelance',
         earn_own: 'Sarili kong benta'
      },
      stuck: 'May problema pa rin? Mag-reply sa Messenger chat natin. May taong tutulong.'
   }
} as const satisfies Record<PapersLanguage, unknown>;
