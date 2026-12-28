// Income interview: the checks that run in CODE over what was said, shown and read
// (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 3.10 and 3.11):
//   1. the contradiction rules table (arithmetic, pay-pattern norms by work, sales vs take-home, dates),
//   2. the betting read of a transaction history (merchant list + patterns; totals worked out here, the
//      document AI only extracts the lines),
//   3. the falsehood signals gathered into one list,
//   4. the desperation score (team-only; never an automatic reject).
// Pure: no imports. The server keeps an identical copy (supabase/functions/_shared/intakeInterviewSignals.ts);
// src/test/interviewSync.test.ts checks the text.

export type Lang2 = 'en' | 'fil';
export type Text2 = Record<Lang2, string>;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

// ── 1. contradictions ───────────────────────────────────────────────────────────────────────────────
export type ContraId =
   | 'lump_vs_rate'
   | 'said_vs_shown'
   | 'wallet_turnover'
   | 'betting_seen'
   | 'sales_vs_keep'
   | 'pay_pattern'
   | 'video_vs_said'
   | 'dates'
   | 'show_mismatch';

/** Everything known about their story at one moment (said on cards / taps / typed, said on video, read from proofs). */
export type Story = {
   saidMonthly: number | null;
   provenMonthly: number | null;
   salesMonthly: number | null;
   videoMonthly: number | null;
   /** The largest single incoming transfer in the proof, and the months they say it covers. */
   lumpPhp: number | null;
   lumpMonths: number | null;
   workKind: string | null;
   role: 'worker' | 'foreman' | 'owner' | null;
   /** How they say they are paid: day / week / d1530 / end / project / changes. */
   pattern: string | null;
   /** Months in this work, when they said it. */
   tenureMonths: number | null;
   /** Months the proof looks back from today (0 = this month), when the reader could tell. */
   proofAgeMonths: number | null;
   showVisible: string | null;
   showMatches: boolean | null;
   bet: { total: number; days: number; top: string | null } | null;
   /**
    * A business / pass-through wallet (2026-12-13): the money that came in and went out over `days`, and the most
    * they SAID on the income cards (their sales, else the top of what they keep). Null / absent = an ordinary wallet.
    */
   wallet?: { inPhp: number; outPhp: number; days: number; saidTop: number } | null;
};
export const EMPTY_STORY: Story = {
   saidMonthly: null,
   provenMonthly: null,
   salesMonthly: null,
   videoMonthly: null,
   lumpPhp: null,
   lumpMonths: null,
   workKind: null,
   role: null,
   pattern: null,
   tenureMonths: null,
   proofAgeMonths: null,
   showVisible: null,
   showMatches: null,
   bet: null
};

export type FollowOption = { id: string; label: Text2 };
export type Contradiction = {
   id: ContraId;
   /** The two facts that disagree, with their numbers (what the AI template gets). */
   a: { what: string; php: number | null };
   b: { what: string; php: number | null };
   /** The exact line for the team: "₱18,000 × 3 = ₱54,000 ≠ ₱100,000". */
   line: string;
   /** Rule-written questions (used when the AI's wording fails validation): first ask, then a narrower one. */
   ask: [Text2, Text2];
   /** Tap answers; each one settles it (or says they cannot). Ids are fixed: the AI may reword labels only. */
   options: FollowOption[];
};

/** Said more than this × shown = does not add up (spec 3.8). */
export const SAID_SHOWN_RATIO = 1.5;
/** A business / pass-through wallet with this many times what they said coming in a month is asked about (businessWallet.ASK_TIMES_SAID). */
export const WALLET_TIMES_SAID = 3;
/** The start of the wallet rule's line for the team (interviewDecide: an unexplained wallet is not counted as a lie). */
export const WALLET_LINE_START = 'Wallet: ';
/** A month of the wallet's money in, as the income cards count one (businessWallet.walletCheck). */
export const walletInMonth = (w: { inPhp: number; days: number }): number => (w.inPhp * 30.4) / Math.max(28, w.days);
const about = (n: number) => peso(n >= 10_000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100);
/** rate × months may miss the transfer by this share of it before it is a contradiction. */
export const LUMP_TOLERANCE = 0.25;
/** One transfer this many × the monthly figure is a lump that needs explaining. */
export const LUMP_FACTOR = 3;

/** Work normally paid by the day or week: a lump at the end suggests a foreman / contractor or money for a team. */
export const PAY_NORMS: Record<string, { usual: string[]; label: Text2 }> = {
   construction: { usual: ['day', 'week'], label: { en: 'construction workers', fil: 'construction worker' } },
   helper: { usual: ['day', 'week', 'd1530', 'end'], label: { en: 'helpers', fil: 'helper' } },
   driver: { usual: ['day', 'week'], label: { en: 'drivers', fil: 'driver' } },
   vendor: { usual: ['day', 'week'], label: { en: 'vendors', fil: 'nagtitinda' } },
   farm: { usual: ['day', 'week', 'changes', 'project'], label: { en: 'farm workers', fil: 'magsasaka' } },
   office: { usual: ['d1530', 'end', 'week'], label: { en: 'employees', fil: 'empleyado' } },
   foreman: { usual: ['project', 'week', 'd1530', 'end', 'changes'], label: { en: 'foremen', fil: 'foreman' } }
};
const SHOW_FITS: Record<string, string[]> = {
   construction: ['site', 'tools'],
   helper: ['home', 'tools', 'stall', 'site'],
   driver: ['vehicle', 'screen'],
   vendor: ['stall', 'screen', 'home'],
   farm: ['site', 'tools'],
   office: ['office', 'screen'],
   foreman: ['site', 'tools', 'screen']
};
/** Does what the "show me" video shows fit the stated work? null = cannot tell. */
export const showFits = (workKind: string | null, visible: string | null): boolean | null => {
   if (!workKind || !visible || visible === 'unclear' || !(workKind in SHOW_FITS)) return null;
   return SHOW_FITS[workKind].includes(visible);
};

const o = (id: string, en: string, fil: string): FollowOption => ({ id, label: { en, fil } });
const UNSURE = o('unsure', 'I’m not sure', 'Hindi ako sigurado');

type Rule = { id: ContraId; title: string; test: (s: Story) => Contradiction | null };

/**
 * THE RULES TABLE, most important first. Each rule is deterministic: the same story gives the same
 * contradiction, line, fallback questions and tap answers.
 */
export const CONTRADICTION_RULES: readonly Rule[] = [
   {
      id: 'lump_vs_rate',
      title: 'Arithmetic: monthly amount × months ≠ the transfer seen (or one transfer ≥ 3× the monthly amount, unexplained)',
      test: (s) => {
         const m = s.saidMonthly ?? s.videoMonthly;
         if (!m || !s.lumpPhp || s.role === 'foreman') return null;
         const n = s.lumpMonths;
         if (n) {
            if (Math.abs(m * n - s.lumpPhp) <= LUMP_TOLERANCE * s.lumpPhp) return null;
         } else if (s.lumpPhp < LUMP_FACTOR * m) return null;
         const fit = Math.round(s.lumpPhp / m);
         const fits = fit >= 2 && fit <= 24 && fit !== n && Math.abs(m * fit - s.lumpPhp) <= LUMP_TOLERANCE * s.lumpPhp;
         return {
            id: 'lump_vs_rate',
            a: { what: 'said per month', php: m },
            b: { what: 'one transfer in the proof', php: s.lumpPhp },
            line: n
               ? `${peso(m)} × ${n} = ${peso(m * n)} ≠ ${peso(s.lumpPhp)}`
               : `One transfer of ${peso(s.lumpPhp)}; says ${peso(m)} a month`,
            ask: [
               {
                  en: `You said ${peso(m)} a month. The transfer was ${peso(s.lumpPhp)}. Is that pay for more months, or for a whole team?`,
                  fil: `Sabi mo ${peso(m)} kada buwan. ${peso(s.lumpPhp)} ang transfer. Sweldo ba iyon ng mas maraming buwan, o para sa buong team?`
               },
               {
                  en: `Are you the foreman who pays others from the ${peso(s.lumpPhp)}? You said ${peso(m)} is yours each month.`,
                  fil: `Ikaw ba ang foreman na nagpapasweldo mula sa ${peso(s.lumpPhp)}? Sabi mo ${peso(m)} ang sa’yo kada buwan.`
               }
            ],
            options: [
               ...(fits ? [o(`months_${fit}`, `It is pay for about ${fit} months`, `Sweldo iyon ng mga ${fit} buwan`)] : []),
               o('team', 'It is money for a whole team', 'Pera iyon para sa buong team'),
               o('not_pay', 'Part of it is not my pay', 'May bahagi na hindi ko sweldo'),
               UNSURE
            ]
         };
      }
   },
   {
      id: 'said_vs_shown',
      title: 'Said more than 1.5× what the proof shows (spec 3.8)',
      test: (s) => {
         if (!s.saidMonthly || !s.provenMonthly || s.saidMonthly <= SAID_SHOWN_RATIO * s.provenMonthly) return null;
         return {
            id: 'said_vs_shown',
            a: { what: 'shown by the proof per month', php: s.provenMonthly },
            b: { what: 'said per month', php: s.saidMonthly },
            line: `Said ${peso(s.saidMonthly)}, proof shows ${peso(s.provenMonthly)}`,
            ask: [
               {
                  en: `Your proof shows about ${peso(s.provenMonthly)} a month. You told us ${peso(s.saidMonthly)}. Help us understand.`,
                  fil: `Mga ${peso(s.provenMonthly)} kada buwan ang nasa proof mo. ${peso(s.saidMonthly)} ang sinabi mo. Tulungan mo kaming maintindihan.`
               },
               {
                  en: `The paper shows ${peso(s.provenMonthly)}. You said ${peso(s.saidMonthly)}. Where does the other money come in?`,
                  fil: `${peso(s.provenMonthly)} ang nasa papel. ${peso(s.saidMonthly)} ang sabi mo. Saan pumapasok ang ibang pera?`
               }
            ],
            options: [
               o('proof_right', 'The proof is right', 'Tama ang proof'),
               o('sales', 'That was sales, not what I keep', 'Benta iyon, hindi ang natitira sa akin'),
               o('cash', 'I get the rest in cash', 'Cash ko nakukuha ang iba'),
               o('other_account', 'It’s in another account', 'Nasa ibang account')
            ]
         };
      }
   },
   {
      id: 'wallet_turnover',
      title: 'A business / pass-through wallet with 3× or more what they said coming in: what is the money, turnover is not income',
      test: (s) => {
         const w = s.wallet;
         if (!w || !(w.saidTop > 0) || !(w.inPhp > 0)) return null;
         const month = walletInMonth(w);
         if (month < WALLET_TIMES_SAID * w.saidTop) return null;
         const days = Math.min(31, Math.max(1, Math.round(w.days)));
         return {
            id: 'wallet_turnover',
            a: { what: 'came into the wallet in a month', php: Math.round(month) },
            b: { what: 'the most they said per month', php: w.saidTop },
            line: `${WALLET_LINE_START}${peso(w.inPhp)} in and ${peso(w.outPhp)} out in ${days} days, said at most ${peso(w.saidTop)} a month`,
            ask: [
               {
                  en: `In the history you sent, about ${about(w.inPhp)} came in and about ${about(w.outPhp)} went out in ${days} days. What is this money?`,
                  // FIL: native check
                  fil: `Sa history na ipinadala mo, mga ${about(w.inPhp)} ang pumasok at mga ${about(w.outPhp)} ang lumabas sa loob ng ${days} araw. Ano ang perang ito?`
               },
               {
                  en: `Is the ${about(w.inPhp)} your business sales, or other people’s money that you pass on?`,
                  // FIL: native check
                  fil: `Ang ${about(w.inPhp)} ba ay benta ng negosyo mo, o pera ng iba na ipinapasa mo lang?`
               }
            ],
            options: [
               o('sales', 'It’s my business sales. I keep less', 'Benta iyon ng negosyo ko. Mas maliit ang natitira sa akin'),
               o('not_pay', 'It’s other people’s money. I pass it on', 'Pera iyon ng iba. Ipinapasa ko lang'),
               o('keep', 'It’s all my own income', 'Sarili kong kita lahat iyon'),
               UNSURE
            ]
         };
      }
   },
   {
      id: 'betting_seen',
      // Since 2026-12-27 the question names no site and does not say betting (George: people hide it once we tell them what
      // we look for). `line`, `a` and `b` are for the team and the AI. The page does not offer "someone else" as a tap.
      title: 'Betting seen in the money history (spec 3.11): asked kindly, compared with the read',
      test: (s) => {
         if (!s.bet || s.bet.total <= 0) return null;
         const name = s.bet.top ?? 'betting apps';
         return {
            id: 'betting_seen',
            a: { what: `going to ${name} this month`, php: s.bet.total },
            b: { what: 'days with such payments', php: null },
            line: `${peso(s.bet.total)} to ${name} on ${s.bet.days} day${s.bet.days === 1 ? '' : 's'}`,
            ask: [
               {
                  en: `We see about ${peso(s.bet.total)} going out to apps and sites this month. Is that right?`,
                  fil: `May nakita kaming mga ${peso(s.bet.total)} na lumabas papunta sa mga app at site ngayong buwan. Tama ba iyon?`
               },
               {
                  en: `About ${peso(s.bet.total)} went out to apps and sites this month. Is that about right, or is it less?`,
                  fil: `Mga ${peso(s.bet.total)} ang lumabas papunta sa mga app at site ngayong buwan. Tama ba iyon, o mas mababa?`
               }
            ],
            options: [
               o('bet_yes', 'Yes, that is right', 'Oo, tama iyon'),
               o('bet_less', 'It is less than that', 'Mas mababa doon'),
               o('bet_not_me', 'Someone else used my account', 'Iba ang gumamit ng account ko'),
               UNSURE
            ]
         };
      }
   },
   {
      id: 'sales_vs_keep',
      title: 'Sales given as take-home: sells, and what they keep equals (or is above) their sales',
      test: (s) => {
         const keep = s.saidMonthly ?? s.videoMonthly;
         if (!keep || !s.salesMonthly || keep < 0.9 * s.salesMonthly) return null;
         return {
            id: 'sales_vs_keep',
            a: { what: 'sales per month', php: s.salesMonthly },
            b: { what: 'said they keep per month', php: keep },
            line: `Sales ${peso(s.salesMonthly)}, says they keep ${peso(keep)} (nothing taken off for costs)`,
            ask: [
               {
                  en: `You said sales of ${peso(s.salesMonthly)} and that you keep ${peso(keep)}. Is that after paying for your goods?`,
                  fil: `Sabi mo ${peso(s.salesMonthly)} ang benta at ${peso(keep)} ang natitira. Bawas na ba doon ang puhunan sa paninda?`
               },
               {
                  en: `From sales of ${peso(s.salesMonthly)}, is ${peso(keep)} really what is left for you?`,
                  fil: `Sa bentang ${peso(s.salesMonthly)}, ${peso(keep)} ba talaga ang natitira sa’yo?`
               }
            ],
            options: [
               o('sales', 'That was sales, not what I keep', 'Benta iyon, hindi ang natitira sa akin'),
               o('keep', 'Yes, that is what I keep', 'Oo, iyon ang natitira sa akin'),
               UNSURE
            ]
         };
      }
   },
   {
      id: 'pay_pattern',
      title: 'Pay pattern unusual for the work: day/week work paid as a lump (foreman / contractor / money for a team?)',
      test: (s) => {
         const norm = s.workKind ? PAY_NORMS[s.workKind] : null;
         if (!norm || s.role === 'foreman' || s.workKind === 'foreman') return null;
         const m = s.saidMonthly ?? s.videoMonthly;
         const lumpPay = s.pattern === 'project' || (s.pattern === 'end' && !norm.usual.includes('end'));
         const lumpSeen = Boolean(m && s.lumpPhp && s.lumpPhp >= LUMP_FACTOR * m);
         if (!(lumpPay || lumpSeen) || !['construction', 'helper', 'driver', 'vendor'].includes(s.workKind as string)) return null;
         const big = s.lumpPhp ?? null;
         return {
            id: 'pay_pattern',
            a: { what: `${norm.label.en} are normally paid daily or weekly`, php: m },
            b: { what: big ? 'one large payment' : 'paid in one lump', php: big },
            line: `${s.workKind}: normally paid daily/weekly, but ${big ? `one payment of ${peso(big)}` : 'says paid in one lump'} — foreman or money for a team?`,
            ask: [
               {
                  en:
                     big && m
                        ? `You said ${peso(m)} a month, but one payment was ${peso(big)}. Do you pay other workers from it?`
                        : 'You said you are paid once at the end. Do you pay other workers from that money?',
                  fil:
                     big && m
                        ? `Sabi mo ${peso(m)} kada buwan, pero may isang bayad na ${peso(big)}. Doon mo ba binabayaran ang ibang trabahador?`
                        : 'Sabi mo isang bagsakan ang bayad sa’yo. Doon mo ba binabayaran ang ibang trabahador?'
               },
               {
                  en:
                     big && m
                        ? `Is the ${peso(big)} all yours, or only ${peso(m)} of it each month?`
                        : 'Are you paid daily, weekly, or once at the end of the job?',
                  fil:
                     big && m
                        ? `Sa’yo ba lahat ang ${peso(big)}, o ${peso(m)} lang kada buwan?`
                        : 'Arawan, lingguhan, o isang bagsakan sa dulo ang bayad sa’yo?'
               }
            ],
            options: [
               o('team', 'Yes, I pay workers from it', 'Oo, doon ko binabayaran ang mga trabahador'),
               o('worker_lump', 'No, I am paid once at the end', 'Hindi, isang bagsakan ang bayad sa akin'),
               o('daily', 'No, I am paid daily or weekly', 'Hindi, arawan o lingguhan ang bayad sa akin'),
               UNSURE
            ]
         };
      }
   },
   {
      id: 'video_vs_said',
      title: 'The amount said on video differs from the amount typed / tapped by more than 1.5×',
      test: (s) => {
         if (!s.saidMonthly || !s.videoMonthly) return null;
         const hi = Math.max(s.saidMonthly, s.videoMonthly);
         const lo = Math.min(s.saidMonthly, s.videoMonthly);
         if (hi <= SAID_SHOWN_RATIO * lo) return null;
         return {
            id: 'video_vs_said',
            a: { what: 'said on video per month', php: s.videoMonthly },
            b: { what: 'told us before per month', php: s.saidMonthly },
            line: `Video says ${peso(s.videoMonthly)} a month, earlier answer says ${peso(s.saidMonthly)}`,
            ask: [
               {
                  en: `In your video you said ${peso(s.videoMonthly)} a month. Before, you told us ${peso(s.saidMonthly)}. Which one is closer?`,
                  fil: `Sa video mo, ${peso(s.videoMonthly)} kada buwan ang sabi mo. Dati, ${peso(s.saidMonthly)} ang sinabi mo. Alin ang mas tama?`
               },
               {
                  en: `Is it ${peso(lo)} or ${peso(hi)} that you keep in a normal month?`,
                  fil: `${peso(lo)} ba o ${peso(hi)} ang natitira sa’yo sa karaniwang buwan?`
               }
            ],
            options: [
               o('use_low', `About ${peso(lo)}`, `Mga ${peso(lo)}`),
               o('use_high', `About ${peso(hi)}`, `Mga ${peso(hi)}`),
               o('varies', 'It changes month to month', 'Pabago-bago kada buwan'),
               UNSURE
            ]
         };
      }
   },
   {
      id: 'dates',
      title: 'Dates that do not fit: the transfer covers more months than they have worked, or the proof is older than the work',
      test: (s) => {
         if (s.tenureMonths == null) return null;
         const covers = s.lumpMonths != null && s.lumpMonths > s.tenureMonths + 1;
         const older = s.proofAgeMonths != null && s.proofAgeMonths > s.tenureMonths + 1;
         if (!covers && !older) return null;
         const n = covers ? (s.lumpMonths as number) : (s.proofAgeMonths as number);
         return {
            id: 'dates',
            a: { what: 'months in this work', php: null },
            b: { what: covers ? 'months the payment covers' : 'months since the proof', php: null },
            line: covers
               ? `Says ${s.tenureMonths} month(s) in this work, but the payment covers ${n} months`
               : `Says ${s.tenureMonths} month(s) in this work, but the proof is ${n} months old`,
            ask: [
               {
                  en: `You said you started ${s.tenureMonths} months ago. The ${covers ? 'payment covers' : 'proof is from'} ${n} months${covers ? '' : ' ago'}. Which is right?`,
                  fil: `Sabi mo ${s.tenureMonths} buwan ka pa lang. ${covers ? `Pang-${n} buwan ang bayad` : `${n} buwan na ang proof`}. Alin ang tama?`
               },
               {
                  en: `How many months have you done this work: ${s.tenureMonths} or ${n}?`,
                  fil: `Ilang buwan ka na sa trabahong ito: ${s.tenureMonths} o ${n}?`
               }
            ],
            options: [
               o('longer', `I have worked there ${n} months or more`, `${n} buwan o mahigit na ako doon`),
               o('proof_old', 'That proof is from older work', 'Sa dating trabaho ang proof na iyon'),
               UNSURE
            ]
         };
      }
   },
   {
      id: 'show_mismatch',
      title: 'The "show me" video shows a place that does not fit the stated work',
      test: (s) => {
         const fits = s.showMatches ?? showFits(s.workKind, s.showVisible);
         if (fits !== false) return null;
         const seen = s.showVisible && s.showVisible !== 'unclear' ? s.showVisible : 'another place';
         return {
            id: 'show_mismatch',
            a: { what: `said work: ${s.workKind ?? 'not said'}`, php: null },
            b: { what: `video shows: ${seen}`, php: null },
            line: `Says ${s.workKind ?? 'work'}, "show me" video shows ${seen === 'office' ? 'an office desk' : seen}`,
            ask: [
               {
                  en: 'Your video shows a different place from the work you told us about. Where do you work most days?',
                  fil: 'Iba ang lugar sa video mo sa trabahong sinabi mo. Saan ka nagtatrabaho kadalasan?'
               },
               { en: 'Is the place in your video where you earn your money?', fil: 'Doon ka ba kumikita sa lugar na nasa video mo?' }
            ],
            options: [
               o('other_place', 'I work in two places', 'Dalawa ang pinagtatrabahuhan ko'),
               o('changed_job', 'I changed jobs', 'Nagpalit ako ng trabaho'),
               o('show_again', 'I can show my real workplace', 'Maipapakita ko ang totoong pinagtatrabahuhan ko'),
               UNSURE
            ]
         };
      }
   }
];
export const CONTRA_IDS: readonly ContraId[] = CONTRADICTION_RULES.map((r) => r.id);

/** Every contradiction in the story right now, most important first. */
export const findContradictions = (s: Story): Contradiction[] =>
   CONTRADICTION_RULES.map((r) => r.test(s)).filter((c): c is Contradiction => Boolean(c));

// ── 2. betting read (spec 3.11) ─────────────────────────────────────────────────────────────────────
/** One line of an e-wallet / bank history, as the document AI extracts it. amount is always positive. */
export type TxLine = { date: string; time?: string | null; amount: number; dir: 'in' | 'out'; text: string };

/** The seed for telegram_bot_settings.gambling_merchants (a JSON list the team maintains). */
export const GAMBLING_SEED: readonly string[] = [
   'BingoPlus',
   'Bingo Plus',
   'Casino Plus',
   'ArenaPlus',
   'Arena Plus',
   'OKBet',
   'OK Bet',
   'Scatter',
   'Color Game',
   'ColorGame',
   'Perya Game',
   'Peryahan',
   'e-Sabong',
   'eSabong',
   'Sabong',
   'Pitmasters',
   'PAGCOR',
   'GGames',
   'G Games',
   'GLife Games',
   'JILI',
   'Bet88',
   'Betso88',
   'PHLWin',
   'Lucky Cola',
   'LuckyCola',
   'Okada Online',
   'Okada Play',
   'Solaire Online',
   'Mega Sportsworld',
   'MSW',
   'Sportsbook',
   '1xBet',
   'Fachai',
   'Tongits Go',
   'PlayTime',
   'Play Time',
   'GameZone',
   'Game Zone',
   '747Live',
   'Nustar Online',
   'Winford',
   'InPlay',
   'BetPH',
   'Bet PH',
   'PBA Bet',
   'ArionPlay',
   'Arion Play',
   'Playmate Leisure',
   'AB Leisure', // AB Leisure Exponent Inc, the company behind BingoPlus: winnings come in under this name
   'Gamemaster Integrated',
   'DigiPlus',
   'PeryaGame',
   'P1 Gaming',
   // 2026-12-13: a casino's GCash name ("Payment to Play Zone", "… Leisure Solutions Corp PT Gaming").
   'Play Zone',
   'PlayZone',
   'PT Gaming',
   // 2026-12-13 (George's list, docs/GAMBLING_CHECKS.md): the short names too, not only "Nustar Online" /
   // "Gamemaster Integrated" / "Playmate Leisure". Pinduoduo was on his list and came off the same day: a shopping app.
   'NuStar',
   'Gamemaster',
   'Playmate',
   // 2026-12-26 (George): S5 Casino; GCash prints "Payment to S5com". Never "S5" alone: a phone, a flat, a class.
   'S5.com',
   'S5 Casino',
   // 2026-12-28 (George: "we only have a list and maybe there's more"). Names Claude's read saw in real histories, checked
   // against PAGCOR's own lists of 15 Dec 2026 and the three before it. The first two were on the team's list only.
   'SuperAce',
   'Super Ace',
   'CP by SLPHC',
   // OKBet's second brand and its companies ("Gavin Ventures Inc_OKplay", "Ekxinum Inc_OKBet").
   'OKPlay',
   'Gavin Ventures',
   'Ekxinum',
   // Casino Plus's company. Never "Stotsenberg" alone: the same company runs a hotel in Clark.
   'Stotsenberg Leisure',
   // One company, renamed in 2026.
   'HawkGaming',
   'Ninogaming',
   'Gemini Gaming',
   'Juan365',
   'Skyline Nexus',
   // Never "FBM" or "Hann" alone: three letters, and Hann is also a hotel in Clark.
   'FBM E-Motion',
   'FBM Play',
   'FBM Casino',
   'Hann Online',
   'Hann Live Online',
   // The companies behind names already above (Bet88, ArionPlay, S5, the lotto, Solaire's second site, NuStar's, DigiPlus's).
   'Trojans Well',
   'NEMO Interactive',
   'Glowlight Corp',
   'Pacific Online Systems',
   'FUNaloMAX',
   'MegaFUNalo',
   'Casino Maxx',
   'PeryaPlay',
   'PeryaPlus',
   'NumeroPlus',
   // Other sites PAGCOR lists. Only names nobody else uses: a brand made of ordinary words ("Sports Plus", "Big Bunny",
   // "Table Game", "Fairplay", "Lucky 88") or of three or four characters ("SG8", "PS88", "IGO") is left out on purpose.
   '789Bingo',
   '789Games',
   'CrazyWinGo',
   'CrazyWin',
   'HappyBinGo',
   'VIPLuckyi',
   'LuckyTok',
   'Tongitstok',
   'PanaloPlay',
   'Patokbet',
   'Patokgame',
   'SwerteGame',
   'Karera Live',
   'Jackpot Combo',
   'GGPoker',
   'Filbet',
   'FilSlots',
   'Betano',
   'Fastwin',
   'Fastspin',
   'BilyarBet',
   'Lucky Taya',
   'KKbet',
   'SayaKing',
   'Bigwin29',
   'LakiWin',
   'LakiPlay',
   'LakiCasino',
   'DeskGame',
   'DeskWin',
   'Winzir',
   'WOWPerya',
   'Wilyonaryo',
   'MegaPerya',
   'PhilWeb',
   // Were on PAGCOR's list in 2024 or 2025, gone now: still in older histories.
   'Bling Win',
   'Luckpot',
   'Piso Game',
   'SuloBet',
   'Anibet',
   'Bethub',
   'PlayPal77',
   'Jade SportsBet',
   // Licensed abroad, taking players here.
   'Ivibet',
   'Dashking88',
   'Hellspin',
   'Lotto',
   'PCSO',
   'Slots',
   'Slot',
   'Casino',
   'Baccarat',
   'Poker'
];
/** Generic words: counted only as whole words, and never inside what looks like a person's name. */
export const GAMBLING_GENERIC: readonly string[] = ['bet', 'bets', 'betting', 'taya', 'pusta', 'sugal', 'wager', 'casino', 'slot', 'slots'];
/** Lending apps and lenders seen in histories (disbursements coming in, repayments going out). */
export const LENDER_SEED: readonly string[] = [
   'GLoan',
   'GGives',
   'GCredit',
   'JuanHand',
   'Tala',
   'Cashalo',
   'BillEase',
   'Home Credit',
   'MocaMoca',
   'Moca Moca',
   'Digido',
   'Finbro',
   'Online Loans Pilipinas',
   'OLP',
   'Mabilis Cash',
   'PesoLoan',
   'Peso Loan',
   'Tonik',
   'Maya Credit',
   'SLoan',
   'SPayLater',
   'Atome',
   'Kviku',
   'Zuki',
   'Fuse Lending',
   'Cashme',
   'Pera247',
   'PeraMoo',
   'UnaCash',
   'Lista Loan',
   'Skyro',
   'TendoPay',
   'Plentina',
   'Blend PH',
   'Lendpinoy',
   'Crezu',
   'Vidalia',
   'OKPeso',
   // Not one lender: the bill in GCash and Maya that several loan apps collect their repayments through (Dragonpay).
   'Dragon Loans',
   'Dragon Loan'
];

const spaced = (s: string) =>
   ` ${String(s ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()} `;
const squash = (s: string) => spaced(s).replace(/ /g, '');
const PERSON_TRANSFER =
   /\b(send money|express send|sent to|transfer(?:red)? to|received from|receive money from|fund transfer to|padala kay|from|to) [a-z]+(?: [a-z]\.?)? [a-z]+\s*$/;

/**
 * Does `key` (a name with its spaces removed) appear in the line starting at the start of a word and
 * ending at the end of one, whatever the spacing between? "BINGO PLUS", "bingoplus" and "B I N G O P L U S"
 * all match "bingoplus"; "Scat Terrado" does not match "scatter". Names of 8+ letters may also run on
 * ("CASINOPLUSPH").
 */
const nameIn = (words: string[], key: string): boolean => {
   for (let i = 0; i < words.length; i += 1) {
      let joined = '';
      for (let j = i; j < words.length && joined.length < key.length; j += 1) {
         joined += words[j];
         if (joined === key) return true;
         if (key.length >= 8 && joined.length > key.length && joined.startsWith(key)) return true;
      }
   }
   return false;
};

/**
 * The betting / gaming name a line matches, or null. Known merchants match whatever the spacing and case
 * ("BINGO PLUS", "bingoplus"), but only on word edges ("Bet88 top up" yes; "Elizabeth", "Betty", "Albet" no);
 * a generic word ("bet", "casino") in a person-to-person transfer is not counted.
 */
export const matchGambling = (text: string, list: readonly string[] = GAMBLING_SEED): string | null => {
   const sp = spaced(text);
   const words = sp.trim().split(' ').filter(Boolean);
   const generic = new Set(GAMBLING_GENERIC);
   for (const name of list) {
      const key = squash(name);
      if (!key || generic.has(key)) continue;
      if (nameIn(words, key)) return name;
   }
   if (!PERSON_TRANSFER.test(sp.trim())) {
      for (const w of GAMBLING_GENERIC) if (words.includes(w)) return w;
   }
   return null;
};
/**
 * "Xendit - ACSLIV18482728012000": the number is glued to the name, so the word rule below never sees it. Paid on payday,
 * with new money in a day or so around it, on more than one person's statement. The app's own name is not known.
 */
export const isAcsliv = (text: string): boolean => /\bacsliv/i.test(text);
export const ACSLIV_NAME = 'ACSLIV (likely a loan app)';
/** "Outgoing transfer for request ID 123": the sender's words for money that came in (incomeDocs.requestIdIn). */
export const REQUEST_ID_IN = /\boutgoing transfer\s+(?:for|or)\s+request\s*id\b/i;
/** That money is a loan only when the same papers also pay ACSLIV back; alone it could be any payout. Pure. */
export const requestIdLoans = <T extends { amount: number; description: string; source_text: string }>(tx: readonly T[]): T[] => {
   const text = (t: T) => `${t.description} ${t.source_text}`;
   return tx.some((t) => t.amount < 0 && isAcsliv(text(t))) ? tx.filter((t) => t.amount > 0 && REQUEST_ID_IN.test(text(t))) : [];
};
export const matchLender = (text: string, list: readonly string[] = LENDER_SEED): string | null => {
   if (isAcsliv(text)) return ACSLIV_NAME;
   const words = spaced(text).trim().split(' ').filter(Boolean);
   for (const name of list) {
      const key = squash(name);
      if (key && nameIn(words, key)) return name;
   }
   return null;
};

export type BettingRead = {
   /** Pesos out to betting / gaming names in the lines read. */
   total: number;
   /** Share of all money in (0–1), null with no money in. */
   shareOfIn: number | null;
   /** Different days with at least one such payment. */
   days: number;
   count: number;
   /** Matched names, biggest first. */
   names: string[];
   patterns: { cashin_then_bet: number; late_night: number; after_loan: number };
   /** Repayments to other lenders seen (pesos, names): a desperation input, not betting. */
   lenderOut: number;
   lenders: string[];
   hold: boolean;
   holdWhy: string[];
};
/** Hold when betting is above this share of proven income, or on this many days in 30 (spec 3.11). */
export const BET_SHARE_HOLD = 0.2;
export const BET_DAYS_HOLD = 8;

const minutesOf = (l: TxLine) => {
   const d = Date.parse(`${l.date}T${/^\d{2}:\d{2}/.test(l.time ?? '') ? (l.time as string).slice(0, 5) : '12:00'}:00Z`);
   return Number.isFinite(d) ? d / 60_000 : null;
};
const hourOf = (l: TxLine) => (/^\d{2}:\d{2}/.test(l.time ?? '') ? Number((l.time as string).slice(0, 2)) : null);

export type NightPays = { count: number; total: number; nights: number };
/**
 * UNNAMED NIGHT PAYMENTS (2026-12-13), for the TEAM only: a question for the call, never a hold and never "betting".
 * Round payments going out between midnight and 6 AM that match no betting name. A GCash "Pay via Scanned QR" line
 * carries no name, so "betting: none seen" says nothing about them. Counted only when it is a habit: at least 6,
 * and three or more a night on average (a night-shift worker buying a meal is not this). Null otherwise. Pure.
 */
export const nightPays = (lines: readonly TxLine[], merchants: readonly string[] = GAMBLING_SEED): NightPays | null => {
   const hits = lines.filter((l) => {
      const h = hourOf(l);
      return l.dir === 'out' && h != null && h < 6 && l.amount >= 100 && l.amount % 100 === 0 && !matchGambling(l.text, merchants);
   });
   const nights = new Set(hits.map((l) => l.date)).size;
   if (hits.length < 6 || hits.length < 3 * nights) return null;
   return { count: hits.length, total: Math.round(hits.reduce((n, l) => n + l.amount, 0)), nights };
};

/**
 * The betting read of a history: totals and patterns worked out here from the extracted lines.
 * `provenMonthly` = their proven income (null → the share of money-in is used for the hold instead).
 */
export const bettingRead = (
   lines: readonly TxLine[],
   provenMonthly: number | null,
   merchants: readonly string[] = GAMBLING_SEED,
   lenders: readonly string[] = LENDER_SEED
): BettingRead => {
   const ok = lines.filter((l) => l && Number.isFinite(l.amount) && l.amount > 0 && (l.dir === 'in' || l.dir === 'out'));
   const byName = new Map<string, number>();
   const days = new Set<string>();
   const lenderNames = new Set<string>();
   let total = 0;
   let count = 0;
   let moneyIn = 0;
   let lenderOut = 0;
   let late = 0;
   let cashin = 0;
   let afterLoan = 0;
   const sorted = [...ok].sort((a, b) => (minutesOf(a) ?? 0) - (minutesOf(b) ?? 0));
   sorted.forEach((l, i) => {
      if (l.dir === 'in') {
         moneyIn += l.amount;
         return;
      }
      const lender = matchLender(l.text, lenders);
      if (lender) {
         lenderOut += l.amount;
         lenderNames.add(lender);
      }
      const name = matchGambling(l.text, merchants);
      if (!name) return;
      total += l.amount;
      count += 1;
      days.add(l.date);
      byName.set(name, (byName.get(name) ?? 0) + l.amount);
      const h = hourOf(l);
      if (h != null && (h >= 23 || h < 5)) late += 1;
      // The money that came in just before it: a small cash-in, or a lending-app disbursement.
      const at = minutesOf(l);
      for (let j = i - 1; j >= 0 && j >= i - 3; j -= 1) {
         const p = sorted[j];
         if (p.dir !== 'in') continue;
         const gap = at != null && minutesOf(p) != null ? at - (minutesOf(p) as number) : null;
         const timed = Boolean(l.time && p.time);
         const close = timed ? gap != null && gap >= 0 && gap <= 60 : p.date === l.date;
         if (!close) break;
         if (matchLender(p.text, lenders)) afterLoan += 1;
         else if (p.amount <= 2000) cashin += 1;
         break;
      }
   });
   const names = [...byName.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
   const shareOfIn = moneyIn > 0 ? total / moneyIn : null;
   const holdWhy: string[] = [];
   if (total > 0 && provenMonthly != null && provenMonthly > 0 && total > BET_SHARE_HOLD * provenMonthly)
      holdWhy.push(`Betting ${peso(total)} is above a fifth of proven income (${peso(provenMonthly)})`);
   if (total > 0 && (provenMonthly == null || provenMonthly <= 0) && shareOfIn != null && shareOfIn > BET_SHARE_HOLD)
      holdWhy.push(`Betting ${peso(total)} is above a fifth of the money coming in`);
   if (days.size >= BET_DAYS_HOLD) holdWhy.push(`Betting on ${days.size} days in the history`);
   return {
      total: Math.round(total),
      shareOfIn: shareOfIn == null ? null : Math.round(shareOfIn * 1000) / 1000,
      days: days.size,
      count,
      names,
      patterns: { cashin_then_bet: cashin, late_night: late, after_loan: afterLoan },
      lenderOut: Math.round(lenderOut),
      lenders: [...lenderNames],
      hold: holdWhy.length > 0,
      holdWhy
   };
};

/** What they picked on the "how much do you bet a month?" card (asked AFTER the read). */
export type BetSaid = 'none' | 'low' | 'mid' | 'high';
export const BET_SAID_MAX: Record<BetSaid, number> = { none: 0, low: 500, mid: 2000, high: Infinity };
/** Said much less than the history shows: more than double their band's top, and at least ₱500 apart. */
export const betSaidLess = (said: BetSaid | null, total: number): boolean => {
   if (!said || total <= 0) return false;
   const top = BET_SAID_MAX[said];
   return total > Math.max(2 * top, top + 500);
};

/** Days the history covers, the longest silent stretch, and whether it stops well before `until` (YYYY-MM-DD). */
export const historyGaps = (lines: readonly TxLine[], until: string | null = null) => {
   const dates = [...new Set(lines.map((l) => l.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
   if (!dates.length) return { spanDays: 0, activeDays: 0, longestGap: 0, stopsEarly: false, short: true, missing: false };
   const day = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
   let longest = 0;
   for (let i = 1; i < dates.length; i += 1) longest = Math.max(longest, day(dates[i]) - day(dates[i - 1]) - 1);
   const span = day(dates[dates.length - 1]) - day(dates[0]) + 1;
   const stopsEarly = until != null && /^\d{4}-\d{2}-\d{2}$/.test(until) && day(until) - day(dates[dates.length - 1]) > 7;
   return { spanDays: span, activeDays: dates.length, longestGap: longest, stopsEarly, short: span < 25, missing: longest >= 7 };
};

// ── 3. falsehood signals ────────────────────────────────────────────────────────────────────────────
export type FalsehoodInput = {
   /** Said vs shown after their answer: 'cash' / 'unanswered' / 'twice' (still ≥ 2× the proof) / null. */
   saidVsShown: 'cash' | 'unanswered' | 'twice' | null;
   saidPhp: number | null;
   shownPhp: number | null;
   /** The exact lines of contradictions still open after the follow-ups. */
   unresolved: string[];
   /** The name on the proof is not the account's name (reader warning or their own "not mine"). */
   nameMismatch: boolean;
   history: { stopsEarly: boolean; missing: boolean; short: boolean } | null;
   /** Stored results of the existing checks (edited / AI-made proof; the same document on another account). */
   editedProof: boolean;
   aiMadeProof: boolean;
   linkedDocument: boolean;
   /** Said less betting than the history shows. */
   betSaidLess: boolean;
   /** Video authenticity (existing checks): reading from a screen, someone prompting. */
   videoReading: boolean;
   videoPrompted: boolean;
   /** A typed answer that looks pasted from an AI tool. */
   pastedAnswer: boolean;
   changedAnswers: number;
};
export type Signal = { code: string; line: string; weight: number };
/** One list for the decision, heaviest first. Team-only wording. */
export const falsehoodSignals = (f: FalsehoodInput): Signal[] => {
   const out: Signal[] = [];
   if (f.aiMadeProof) out.push({ code: 'ai_made_proof', line: 'Proof looks AI-made (existing check)', weight: 10 });
   if (f.editedProof) out.push({ code: 'edited_proof', line: 'Proof looks edited (existing check)', weight: 9 });
   if (f.linkedDocument) out.push({ code: 'linked_document', line: 'The same document was used by another account', weight: 9 });
   if (f.nameMismatch) out.push({ code: 'name_mismatch', line: 'Name on the proof is not the account’s name', weight: 8 });
   for (const line of f.unresolved) out.push({ code: 'unresolved', line: `Does not add up: ${line}`, weight: 7 });
   const gap = f.saidPhp != null && f.shownPhp != null ? ` (said ${peso(f.saidPhp)}, shown ${peso(f.shownPhp)})` : '';
   if (f.saidVsShown === 'twice')
      out.push({ code: 'said_twice_shown', line: `Still says at least twice what the proof shows${gap}`, weight: 7 });
   if (f.saidVsShown === 'unanswered')
      out.push({ code: 'said_vs_shown', line: `Said more than the proof shows and did not explain${gap}`, weight: 6 });
   if (f.saidVsShown === 'cash') out.push({ code: 'rest_in_cash', line: `Says the rest comes in cash (not counted)${gap}`, weight: 4 });
   if (f.betSaidLess) out.push({ code: 'bet_said_less', line: 'Said much less betting than the history shows', weight: 6 });
   if (f.history?.stopsEarly) out.push({ code: 'history_stops', line: 'History stops abruptly before the upload date', weight: 5 });
   if (f.history?.missing) out.push({ code: 'history_gap', line: 'History is missing a week or more', weight: 5 });
   if (f.history?.short && !f.history.missing && !f.history.stopsEarly)
      out.push({ code: 'history_short', line: 'History covers less than 25 days', weight: 2 });
   if (f.videoPrompted) out.push({ code: 'video_prompted', line: 'Someone was prompting them on video', weight: 6 });
   if (f.videoReading) out.push({ code: 'video_reading', line: 'Reading from a screen on video', weight: 5 });
   if (f.pastedAnswer) out.push({ code: 'pasted_answer', line: 'A typed answer looks pasted from an AI tool', weight: 4 });
   if (f.changedAnswers >= 2) out.push({ code: 'changed_answers', line: `Changed their answer ${f.changedAnswers} times`, weight: 2 });
   return out.sort((a, b) => b.weight - a.weight);
};

// ── 4. desperation score (team-only) ────────────────────────────────────────────────────────────────
/** The inputs, exactly as spec 3.11 lists them. null = not known (counts as no). */
export type DesperationInput = {
   /** Left after rent, bills and debts (pesos; ≤ 0 = nothing left). */
   leftOverPhp: number | null;
   lateBills: boolean | null;
   lendingApps: number | null;
   lateWithLender: boolean | null;
   /** Repayments to other lenders seen in the history. */
   lenderRepayments: boolean | null;
   /** Asks for the maximum with urgent wording (the existing urgent / CAPS rule's stored result). */
   urgentMax: boolean | null;
   needToday: boolean | null;
   /** Borrowing given as the way to repay. */
   borrowToRepay: boolean | null;
   /** Re-registration, or linked accounts (the existing check's stored result). */
   linkedOrReRegistered: boolean | null;
   /** Many messages in a short span. */
   messageBurst: boolean | null;
};
export const DESPERATION_WEIGHTS = {
   nothing_left: 3,
   late_bills: 2,
   lending_apps: 3,
   lender_repayments: 2,
   urgent_max: 2,
   need_today: 2,
   borrow_to_repay: 3,
   linked: 2,
   message_burst: 1
} as const;
/** calm 0–2 · stretched 3–5 · desperate 6+. */
export const DESPERATION_BANDS = { stretched: 3, desperate: 6 } as const;
export type DesperationBand = 'calm' | 'stretched' | 'desperate';
export type Desperation = { score: number; band: DesperationBand; reasons: string[]; note: string | null };
/** "need it today", "kailangan ko na ngayon", "urgent", "ASAP": the wording inputs, from any text they wrote. */
export const needTodayWording = (text: string): boolean =>
   /\b(need (it|the money|this)? ?(today|now|right now|asap|tonight)|kailangan(g)? ?(ko|na|ko na|na ko)? ?(na )?(ngayon|agad|today|now|asap|mamaya|kaagad)|ngayon na|asap|urgent(ly)?|emergency|karon dayon|kinahanglan (nako )?karon|as soon as possible|now na)\b/i.test(
      text
   );

export const desperationScore = (d: DesperationInput): Desperation => {
   const hits: Array<[number, string]> = [];
   const w = DESPERATION_WEIGHTS;
   if (d.leftOverPhp != null && d.leftOverPhp <= 0) hits.push([w.nothing_left, 'nothing left after rent, bills and debts']);
   if (d.lateBills) hits.push([w.late_bills, 'late bills']);
   if ((d.lendingApps ?? 0) >= 2) hits.push([w.lending_apps, `${d.lendingApps} lending apps`]);
   else if (d.lateWithLender) hits.push([w.lending_apps, 'late with a lender']);
   if (d.lenderRepayments) hits.push([w.lender_repayments, 'repayments to other lenders in the history']);
   if (d.urgentMax) hits.push([w.urgent_max, 'asks for the maximum with urgent wording']);
   if (d.needToday) hits.push([w.need_today, '“need it today”']);
   if (d.borrowToRepay) hits.push([w.borrow_to_repay, 'borrowing given as the way to repay']);
   if (d.linkedOrReRegistered) hits.push([w.linked, 're-registration or linked accounts']);
   if (d.messageBurst) hits.push([w.message_burst, 'many messages in a short span']);
   hits.sort((a, b) => b[0] - a[0]);
   const score = hits.reduce((s, h) => s + h[0], 0);
   const band: DesperationBand =
      score >= DESPERATION_BANDS.desperate ? 'desperate' : score >= DESPERATION_BANDS.stretched ? 'stretched' : 'calm';
   return {
      score,
      band,
      reasons: hits.map((h) => h[1]),
      note: band === 'desperate' ? 'If approved: start amount only; pace rules from day one.' : null
   };
};

// ── words that never reach an applicant ─────────────────────────────────────────────────────────────
/** Checked on every applicant-facing string (ours and anything the AI writes). */
export const BANNED_WORDS: readonly string[] = [
   'lie',
   'lies',
   'lying',
   'liar',
   'lied',
   'fake',
   'faked',
   'fraud',
   'fraudulent',
   'scam',
   'cheat',
   'cheating',
   'suspicious',
   'gambling problem',
   'gambling',
   'gambler',
   'addict',
   'addiction',
   'desperate',
   'desperation',
   'sinungaling',
   'nagsisinungaling',
   'peke',
   'manloloko',
   'sugarol',
   'adik',
   'dishonest',
   'false',
   'tier'
];
export const hasBannedWord = (text: string): string | null => {
   const sp = spaced(text);
   return BANNED_WORDS.find((w) => sp.includes(spaced(w))) ?? null;
};
