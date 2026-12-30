import type { LocaleCode } from '@/i18n/translations';
import { type Lang, OPTIONS } from '@/lib/intake/cards';
import { CHECKIN_APP_WHY, type CheckinAnswers, type CheckinOpt, optText } from '@/lib/loanCheckin';

// Words for the "Your money now" card (MoneyNowStep.tsx), English and Filipino; other languages read the English.
// Few words a screen; Filipino is everyday Taglish. FIL: native check (every Filipino line in this file).

export const MONEY_NOW_COPY = {
   en: {
      title: 'Your money now',
      steps: ['Your work.', 'Home costs.', 'Extra income.', 'What you owe.', 'This loan.'],
      recheckStep: 'Still the same?',
      // "Main": somebody with a job who also sells picks the job here; the selling comes on the Extra income screen.
      work: 'What is your main income?',
      workOpt: { job: 'I have a job', sell: 'I sell things', family: 'Family sends money', none: 'No work now' },
      jobHowLong: 'How long in this job?',
      sellHowLong: 'How long selling?',
      jobType: 'What kind of work?',
      days: 'Days a week',
      hours: 'Hours a day',
      hoursLow: '4 or less',
      hoursHigh: '12 or more',
      rent: 'Do you pay rent?',
      rentOpt: {
         pay: 'Yes, I pay rent',
         share: 'I share the rent',
         own: 'I own my home',
         family: 'I live with family',
         job: 'My job gives me a place'
      },
      rentAmount: 'Rent a month',
      shareAmount: 'Your share a month',
      guess: 'A guess is fine.',
      bills: 'Water and electricity a month',
      billsNone: 'Someone else pays',
      side: 'Any extra income?',
      sideFrom: 'From where?',
      tapAll: 'Tap all that apply.',
      aMonth: 'How much a month?',
      owe: 'Do you owe money now?',
      oweHint: 'Not loans taken from your pay. Tell us all of it.',
      oweWho: 'Who to?',
      oweMonth: 'How much do you pay a month, all together?',
      late: 'Are you paying on time?',
      onTime: 'On time',
      isLate: 'Late',
      appUsed: 'Ever used a lending app?',
      appAbout: 'About the lending app',
      appTotal: 'How much do you still owe there, in total?',
      appTotalHint: '0 if it’s paid off.',
      appWhy: 'Why not borrow there now?',
      appWhyOpt: {
         limit: 'Limit used up',
         interest: 'Interest too high',
         no: 'They said no',
         late: 'I’m late with them',
         options: 'I like options',
         rather: 'Rather not say'
      },
      gscore: 'Your GScore in GCash',
      gscoreHint: '0 to 1,000',
      gscoreDunno: 'I don’t know',
      payback: 'How will you pay it back?',
      backup: 'If we can’t lend now, what will you do?',
      no: 'No',
      yes: 'Yes',
      neverApp: 'No',
      usedApp: 'Yes',
      next: 'Continue',
      same: 'Still the same',
      changed: 'Something changed',
      back: 'Back',
      later: 'Later',
      error: 'Couldn’t save. Try again.',
      line: { work: 'Work', home: 'Home', side: 'Extra', owe: 'Owe', app: 'Lending app' },
      daysShort: (n: number) => `${n} day${n === 1 ? '' : 's'}`,
      hoursShort: (n: number) => (n <= 4 ? '4 hrs or less' : n >= 12 ? '12+ hrs' : `${n} hrs`),
      rentLine: (php: string, shared: boolean) => `Rent ${php}${shared ? ' (shared)' : ''}`,
      noRent: 'No rent',
      noRentWhy: { own: 'No rent: I own my home', family: 'No rent: I live with family', job: 'No rent: my job gives me a place' },
      billsLine: (php: string) => `Water and electricity ${php}`,
      billsPaidBy: 'Someone else pays the bills',
      none: 'None',
      aMonthShort: (php: string) => `${php} a month`,
      neverUsed: 'Never used one',
      owedThere: (php: string) => `Owe ${php}`,
      gscoreLine: (n: number | null) => (n == null ? 'GScore: don’t know' : `GScore ${n}`)
   },
   fil: {
      title: 'Ang pera mo ngayon',
      steps: ['Ang trabaho mo.', 'Gastos sa bahay.', 'Dagdag na kita.', 'Mga utang mo.', 'Itong loan.'],
      recheckStep: 'Pareho pa rin ba?',
      work: 'Ano ang pangunahing kita mo?',
      workOpt: { job: 'May trabaho', sell: 'Nagtitinda', family: 'May nagpapadala', none: 'Walang work ngayon' },
      jobHowLong: 'Gaano ka na katagal dito?',
      sellHowLong: 'Gaano ka na katagal nagtitinda?',
      jobType: 'Anong klase ng trabaho?',
      days: 'Ilang araw sa isang linggo?',
      hours: 'Ilang oras kada araw?',
      hoursLow: '4 pababa',
      hoursHigh: '12 pataas',
      rent: 'Nagrerenta ka ba?',
      rentOpt: {
         pay: 'Oo, may renta',
         share: 'May kahati sa renta',
         own: 'Sarili kong bahay',
         family: 'Nakatira sa pamilya',
         job: 'Libreng tirahan sa trabaho'
      },
      rentAmount: 'Renta kada buwan',
      shareAmount: 'Ang hati mo kada buwan',
      guess: 'Kahit tantya lang.',
      bills: 'Tubig at kuryente kada buwan',
      billsNone: 'May ibang nagbabayad',
      side: 'May extra income ka ba?',
      sideFrom: 'Saan galing?',
      tapAll: 'Piliin lahat ng tugma.',
      aMonth: 'Magkano kada buwan?',
      owe: 'May binabayaran ka bang utang ngayon?',
      oweHint: 'Hindi kasama ang kinakaltas sa sweldo. Sabihin lahat.',
      oweWho: 'Kanino?',
      oweMonth: 'Magkano ang hulog kada buwan, lahat-lahat?',
      late: 'Updated ka ba sa bayad?',
      onTime: 'Updated',
      isLate: 'May delay',
      appUsed: 'Nakagamit ka na ba ng lending app?',
      appAbout: 'Tungkol sa lending app',
      appTotal: 'Magkano pa utang mo doon lahat-lahat?',
      appTotalHint: '0 kung bayad na.',
      appWhy: 'Bakit hindi doon umutang ngayon?',
      appWhyOpt: {
         limit: 'Ubos na ang limit',
         interest: 'Mataas ang interes',
         no: 'Hindi sila pumayag',
         late: 'May delay ako sa kanila',
         options: 'Gusto ko ng ibang option',
         rather: 'Huwag na lang'
      },
      gscore: 'GScore mo sa GCash',
      gscoreHint: '0 hanggang 1,000',
      gscoreDunno: 'Hindi ko alam',
      payback: 'Paano mo ito babayaran?',
      backup: 'Kung hindi kami makapagpahiram ngayon, ano ang gagawin mo?',
      no: 'Wala',
      yes: 'Meron',
      neverApp: 'Hindi pa',
      usedApp: 'Oo',
      next: 'Tuloy',
      same: 'Pareho pa rin',
      changed: 'May nagbago',
      back: 'Bumalik',
      later: 'Mamaya na',
      error: 'Hindi na-save. Subukan ulit.',
      line: { work: 'Trabaho', home: 'Bahay', side: 'Extra', owe: 'Utang', app: 'Lending app' },
      daysShort: (n: number) => `${n} araw`,
      hoursShort: (n: number) => (n <= 4 ? '4 oras pababa' : n >= 12 ? '12 oras pataas' : `${n} oras`),
      rentLine: (php: string, shared: boolean) => `Renta ${php}${shared ? ' (hati)' : ''}`,
      noRent: 'Walang renta',
      noRentWhy: {
         own: 'Walang renta: sarili kong bahay',
         family: 'Walang renta: nakatira sa pamilya',
         job: 'Walang renta: libreng tirahan sa trabaho'
      },
      billsLine: (php: string) => `Tubig at kuryente ${php}`,
      billsPaidBy: 'May ibang nagbabayad ng bills',
      none: 'Wala',
      aMonthShort: (php: string) => `${php} kada buwan`,
      neverUsed: 'Hindi pa nakagamit',
      owedThere: (php: string) => `Utang ${php}`,
      gscoreLine: (n: number | null) => (n == null ? 'GScore: hindi alam' : `GScore ${n}`)
   }
};
export type MoneyNowCopy = (typeof MONEY_NOW_COPY)['en'];

/** The other languages read the English, translated on the page. "Home" there means the home page, so this row has its own word. */
export const HOME_LINE: Partial<Record<LocaleCode, string>> = { id: 'Rumah', th: 'บ้าน', vi: 'Nhà' };
/** One "Still the same?" line in pieces ("Full-time", ", ", "6 days"): each piece its own text, so the page can translate it. Pure. */
export const linePieces = (text: string): string[] => text.split(/( · |, )/);

export const peso = (n: number) => `₱${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

/** Sign-up's options (OPTIONS) as chips in one language. */
export const chipsOf = (opts: readonly CheckinOpt[], lang: Lang) => opts.map((x) => ({ id: x.id, text: x.label[lang] }));

export const appWhyChips = (copy: MoneyNowCopy) => CHECKIN_APP_WHY.map((id) => ({ id: id as string, text: copy.appWhyOpt[id] }));

/** Pure: the five "Still the same?" lines (work, home, extra income, what they owe, lending app) of a whole answer. */
export function recheckLines(a: CheckinAnswers, lang: Lang): Array<{ key: keyof MoneyNowCopy['line']; label: string; text: string }> {
   const copy = MONEY_NOW_COPY[lang];
   const words = (opts: readonly CheckinOpt[], picked: string[]) =>
      picked
         .map((id) => optText(opts, id, lang))
         .filter(Boolean)
         .join(', ');

   const work = [
      copy.workOpt[a.work],
      a.jobstart ? optText(OPTIONS.jobstart, a.jobstart, lang)?.toLowerCase() : null,
      a.worktime
         ? [optText(OPTIONS.worktime, a.worktime.type, lang), copy.daysShort(a.worktime.days), copy.hoursShort(a.worktime.hours)].join(', ')
         : null
   ];
   const home = [
      a.rent.mode === 'none'
         ? a.rent.home
            ? copy.noRentWhy[a.rent.home]
            : copy.noRent
         : copy.rentLine(peso(a.rent.amount ?? 0), a.rent.mode === 'share'),
      a.bills.none ? copy.billsPaidBy : copy.billsLine(peso(a.bills.amount ?? 0))
   ];
   const side = a.side.has === 'yes' ? [copy.aMonthShort(peso(a.side.amount ?? 0)), words(OPTIONS.sidefrom, a.side.from)] : [copy.none];
   const owe =
      a.debts.has === 'yes'
         ? [
              copy.aMonthShort(peso(a.debts.monthly ?? 0)),
              words(OPTIONS.owe, a.debts.who),
              a.debts.late === 'yes' ? copy.isLate : copy.onTime
           ]
         : [copy.none];
   const app = a.app.used === 'yes' ? [copy.owedThere(peso(a.app.total ?? 0)), copy.gscoreLine(a.app.gscore)] : [copy.neverUsed];
   const join = (parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' · ');
   return [
      { key: 'work', label: copy.line.work, text: join(work) },
      { key: 'home', label: copy.line.home, text: join(home) },
      { key: 'side', label: copy.line.side, text: join(side) },
      { key: 'owe', label: copy.line.owe, text: join(owe) },
      { key: 'app', label: copy.line.app, text: join(app) }
   ];
}
