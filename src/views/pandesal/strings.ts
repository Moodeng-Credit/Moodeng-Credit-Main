// Moodeng's Panaderya + "While you wait": every borrower string, English + Filipino (Taglish).
// Per-feature copy table read with useLocalization().locale (same pattern as src/views/baseLessons/strings.ts);
// any locale other than 'fil' gets English. Indonesian users never see these screens.
//
// NATIVE CHECK NEEDED: the Taglish comes from the approved prototypes (scratchpad panaderya.html STRINGS,
// wait-hub/strings.json) and has not been read by a native speaker. Keys marked NEW were written in the app
// port and were never in a prototype.
//
// Numbers are never written into a sentence here: every amount, price, count and cap is a {placeholder} the
// screens fill from the server. Rules (test: src/test/pandesalStrings.test.ts): both languages for every key;
// no banned word (wallet, loan shark, bet, gamble, jackpot, cashback, win money, tier, level, limited).

export type PdlLang = 'en' | 'fil';
type Pair = { en: string; fil: string };

export const BAKERY_STRINGS = {
   hello: { en: 'Welcome! Trade your Pandesal here.', fil: 'Tara! Dito mo i-trade ang Pandesal mo.' },
   helloPoor: { en: "Keep baking. You're getting there!", fil: 'Bake lang nang bake. Malapit ka na!' },
   earned: { en: 'Pandesal earned', fil: 'Pandesal na naipon' },
   spend: { en: 'Pandesal to spend', fil: 'Pandesal na pang-trade' },
   shelf: { en: 'On the shelf', fil: 'Nasa estante' },
   n_limit: { en: '+${a} on your limit', fil: '+${a} sa limit mo' },
   // Switch raise_amount_hidden (owner, 2026-12-22): how big the boost is shows only after the trade or the claim.
   // The h* keys below are the same lines without the amount.
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hn_limit: { en: 'A small limit boost', fil: 'Maliit na dagdag sa limit mo' },
   /** The same item inside "Trade {n} Pandesal for {item}?" */
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hn_limitAsk: { en: 'a small limit boost', fil: 'maliit na dagdag sa limit mo' },
   /** CHANGED: the bakery's spin is a Moo-Spin ticket */
   n_spin: { en: 'One Moo-Spin', fil: 'Isang Moo-Spin' },
   n_lucky: { en: 'One lucky try', fil: 'Isang lucky try' },
   n_fee: { en: '−${a} on your next fee', fil: '−${a} sa susunod mong fee' },
   month: { en: 'This month: ${u} of ${c}', fil: 'Ngayong buwan: ${u} sa ${c}' },
   get: { en: 'Get +${a}', fil: 'Kunin ang +${a}' },
   /** NEW (decision a): the month is full, nothing is taken. */
   backNext: { en: 'Back next month', fil: 'Balik sa susunod na buwan' },
   /** NEW */
   monthFull: { en: 'This month is full.', fil: 'Puno na ang buwan na ito.' },
   top: { en: "You're at your top for now", fil: 'Nasa tuktok ka na sa ngayon' },
   topSub: { en: 'The other treats are still yours to trade.', fil: 'Puwede mo pa ring i-trade ang ibang treats.' },
   /** NEW (server says the +$ item is not unlocked yet) */
   locked: { en: 'Repay a loan on time to unlock this', fil: 'Magbayad ng loan on time para ma-unlock ito' },
   more: { en: '{n} more to go', fil: '{n} pa' },
   kind: { en: '{n} more to go. Pay on time to bake more.', fil: '{n} pa. Magbayad on time para dumami.' },
   how: { en: 'How to bake more', fil: 'Paano dumami ang Pandesal' },
   e1: { en: 'Pay on time', fil: 'Magbayad on time' },
   e2: { en: '{n} in a row', fil: '{n} sunod-sunod' },
   /** NEW (bakery clarity, 2026-12-01; Filipino: native check): the games pay Pandesal now (daily cap from the server) */
   e_games: { en: 'Fiesta games: up to {n} a day', fil: 'Fiesta games: hanggang {n} kada araw' },
   /** NEW (bakery clarity): the hub's feeding reward, every {n} days in a row */
   e_feed: { en: 'Feed Moodeng {n} days in a row', fil: 'Pakainin si Moodeng nang {n} araw na sunod-sunod' },
   here: { en: 'Here you go!', fil: 'Heto na!' },
   trade: { en: 'Trade {n} Pandesal', fil: 'I-trade ang {n} Pandesal' },
   hold: { en: 'Hold the button to trade', fil: 'Pindutin nang matagal para i-trade' },
   again: { en: 'Tap again to trade', fil: 'I-tap ulit para i-trade' },
   left: { en: 'You will have {n} left to spend', fil: '{n} ang matitira mong pang-trade' },
   back: { en: 'Back to the shelf', fil: 'Balik sa estante' },
   yourLimit: { en: 'Your limit', fil: 'Limit mo' },
   yourTop: { en: 'Your top', fil: 'Tuktok mo' },
   of: { en: '${l} of ${c}', fil: '${l} sa ${c}' },
   d_limit: { en: 'Yay! Your limit went up.', fil: 'Yehey! Tumaas ang limit mo.' },
   d_spin: { en: 'One Moo-Spin is yours.', fil: 'May isang Moo-Spin ka.' },
   d_lucky: { en: 'One lucky try is yours.', fil: 'May isang lucky try ka.' },
   d_fee: { en: '${a} off your next fee.', fil: 'Bawas ${a} sa susunod mong fee.' },
   bake: { en: 'Pay on time to bake more Pandesal.', fil: 'Magbayad on time para dumami ang Pandesal mo.' },
   /** CHANGED (CHANGES 32): the chip's number is labelled "to spend" */
   chip: { en: '{n} to spend · Trade', fil: '{n} pang-trade · I-trade' },
   /** NEW (CHANGES 32): the hero's number, when spending is on */
   heroEarned: { en: '{n} earned', fil: '{n} naipon' },
   ready: { en: '+${a} ready', fil: '+${a} ready na' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hReady: { en: 'Boost ready', fil: 'May dagdag na' },
   visit: { en: 'Visit the bakery', fil: 'Pumunta sa panaderya' },
   want: { en: 'Want +${a}? Trade Pandesal', fil: 'Gusto mo ng +${a}? I-trade ang Pandesal' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hWant: { en: 'Want a small boost? Trade Pandesal', fil: 'Gusto mo ng maliit na dagdag? I-trade ang Pandesal' },
   /** NEW (contract refusals) */
   notNow: { en: 'Not right now', fil: 'Hindi pa ngayon' },
   /** NEW */
   triedToday: { en: 'Back tomorrow', fil: 'Balik bukas' },
   /** NEW */
   overdue: { en: 'Repay your loan first.', fil: 'Bayaran muna ang loan mo.' },
   /** NEW (the lucky try is played in the trade) */
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
   luckyMiss: { en: 'Not this time.', fil: 'Hindi pa ngayon.' },
   /** NEW */
   luckyWon: { en: 'Lucky! +${a} is yours.', fil: "Swerte! Sa'yo na ang +${a}." },
   /** Won, but waiting for their Claim tap. */
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hLuckyWon: { en: 'Lucky! A limit boost is yours.', fil: "Swerte! Sa'yo na ang dagdag sa limit." },
   /** NEW */
   luckyKept: { en: 'Lucky! Your +${a} is kept safe for you.', fil: "Swerte! Nakatabi ang +${a} mo para sa'yo." },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hLuckyKept: { en: 'Lucky! Your limit boost is kept safe for you.', fil: "Swerte! Nakatabi ang dagdag sa limit mo para sa'yo." },
   /** NEW */
   claimLimit: { en: 'Claim +${a}', fil: 'Kunin ang +${a}' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hClaimLimit: { en: 'Claim', fil: 'Kunin' },
   /** NEW */
   spinGo: { en: 'Spin now', fil: 'Mag-spin na' },
   /** Moo-Spin retired (spec 6s): a spin bought here and never spun came back. Filipino: DRAFT, native check. */
   spinBack: {
      en: 'We closed the Moo-Spin, so the {n} Pandesal you paid for your spin is back in your basket. Thank you!',
      fil: 'Isinara na namin ang Moo-Spin, kaya ibinalik na namin sa basket mo ang {n} Pandesal na ibinayad mo sa spin. Salamat!'
   },
   claimSay: { en: '{n} on-time payments in a row!', fil: '{n} sunod-sunod na on-time na bayad!' },
   /** NEW (a reward with no streak count) */
   /** NEW */
   claimSayFirst: { en: 'Your first on-time payment!', fil: 'Ang una mong on-time na bayad!' },
   /** NEW */
   claimSayFeed: { en: 'You fed Moodeng every day!', fil: 'Pinakain mo si Moodeng araw-araw!' },
   claimSayAny: { en: 'A reward for you!', fil: 'May reward ka!' },
   /** NEW (invite_reward = pandesal) */
   claimSayInvite: { en: 'A friend you invited paid on time!', fil: 'Nagbayad on time ang kaibigang inimbita mo!' },
   /** NEW (invite_reward = pandesal) */
   claimSayCard: { en: 'Your Shark Fighter Card is full!', fil: 'Puno na ang Shark Fighter Card mo!' },
   claim: { en: 'Claim {n} Pandesal', fil: 'I-claim ang {n} Pandesal' },
   claimed: { en: '+{n} Pandesal. Nice baking!', fil: '+{n} Pandesal. Ang galing mo!' },
   claimBadge: { en: 'Claim', fil: 'I-claim' },
   pay1: { en: '1 more on-time payment', fil: '1 on-time na bayad pa' },
   payN: { en: '{n} more on-time payments', fil: '{n} on-time na bayad pa' },
   chipAria: { en: 'Pandesal to spend: {n}. Open the bakery', fil: 'Pandesal na pang-trade: {n}. Buksan ang panaderya' },
   /** NEW */
   busy: { en: 'One moment…', fil: 'Sandali lang…' },
   /** NEW (same words as the limit claim card) */
   failed: { en: 'That did not work. Tap again.', fil: 'Hindi gumana. I-tap ulit.' },
   /** NEW (a trade with no answer: it may have gone through, so never "tap again") */
   tradeUnsure: { en: 'Check your basket before you trade again.', fil: 'Tingnan muna ang basket mo bago mag-trade ulit.' },
   /** NEW */
   closed: { en: 'The bakery is closed for now.', fil: 'Sarado muna ang panaderya.' },
   /** NEW */
   home: { en: 'Home', fil: 'Home' },
   // ── bakery clarity (2026-12-01). Every Filipino line here is NEW: NATIVE CHECK NEEDED. ──
   /** the line under the header */
   intro: { en: 'Earn Pandesal, then trade it here.', fil: 'Mag-ipon ng Pandesal, tapos i-trade dito.' },
   /** "earned" as a small line (the big number is "to spend") */
   earnedLine: { en: '{n} earned in total · Moodeng grows with every one', fil: '{n} naipon lahat · Lumalaki si Moodeng sa bawat isa' },
   /** the purple button on a card that can be traded now */
   tradeBtn: { en: 'Trade', fil: 'I-trade' },
   /** the confirm step: {item} is the item's name */
   ask: { en: 'Trade {n} Pandesal for {item}?', fil: 'I-trade ang {n} Pandesal para sa {item}?' },
   /** short: the gap in plain words next to the price */
   gap: { en: 'You have {h} · need {n} more', fil: 'May {h} ka · kailangan pa ng {n}' },
   soon: { en: 'Coming soon', fil: 'Malapit na' },
   x_fee: { en: "Pay ${a} less on your next loan's fee.", fil: 'Bawas ${a} sa fee ng susunod mong loan.' },
   /** (one lucky try a day in all: the free Shark Chomp try and this one are the same try) */
   x_lucky: {
      en: "Today's lucky try at +${a}, without playing a game.",
      fil: 'Ang lucky try mo ngayong araw para sa +${a}, kahit hindi maglaro.'
   },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hx_lucky: {
      en: "Today's lucky try at a small limit boost, without playing a game.",
      fil: 'Ang lucky try mo ngayong araw para sa maliit na dagdag sa limit, kahit hindi maglaro.'
   },
   r_repay: { en: 'Opens after an on-time payment', fil: 'Bubukas pagkatapos ng on-time na bayad' },
   r_month: { en: "You've grown enough this month. Back on {d}", fil: 'Sapat na ang paglaki mo ngayong buwan. Balik sa {d}' },
   r_monthNext: {
      en: "You've grown enough this month. Back next month",
      fil: 'Sapat na ang paglaki mo ngayong buwan. Balik sa susunod na buwan'
   },
   r_top: { en: "You're at your highest limit", fil: 'Nasa pinakamataas na limit ka na' },
   r_tried: { en: "You've had today's lucky try. Back tomorrow", fil: 'Nagamit mo na ang lucky try ngayong araw. Balik bukas' },
   r_wins: { en: "You've had {n} lucky +${a} this month. Back on {d}", fil: 'Naka-{n} lucky +${a} ka na ngayong buwan. Balik sa {d}' },
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hr_wins: { en: "You've had {n} lucky wins this month. Back on {d}", fil: 'Naka-{n} lucky win ka na ngayong buwan. Balik sa {d}' },
   r_haveOne: { en: 'You have one waiting for your next loan', fil: 'May isa ka nang naghihintay para sa susunod mong loan' },
   r_monthly: { en: 'One a month. Back on {d}', fil: 'Isa kada buwan. Balik sa {d}' },
   altMoodeng: { en: 'Moodeng', fil: 'Si Moodeng' },
   // NEW (Moodeng's wardrobe, 2026-12-01). Filipino: DRAFT, native check needed.
   wTitle: { en: "Moodeng's wardrobe", fil: 'Aparador ni Moodeng' },
   wLine: { en: 'Dress up Moodeng. Your limit stays the same.', fil: 'Bihisan si Moodeng. Hindi nagbabago ang limit mo.' },
   wGet: { en: 'Get', fil: 'Kunin' },
   wWear: { en: 'Wear', fil: 'Isuot' },
   wWearing: { en: 'Wearing', fil: 'Suot niya' },
   wNone: { en: 'No outfit', fil: 'Walang suot' },
   wAsk: { en: 'Get the {name} for {n} Pandesal?', fil: 'Kunin ang {name} sa {n} Pandesal?' },
   wKeep: { en: 'Moodeng keeps it. Your limit stays the same.', fil: 'Kay Moodeng na ito. Hindi nagbabago ang limit mo.' },
   wYes: { en: 'Yes, get it', fil: 'Oo, kunin' },
   wMine: { en: "It's yours!", fil: "Sa'yo na!" },
   wWearNow: { en: 'Wear it now', fil: 'Isuot na' },
   wHave: { en: 'You have it already.', fil: 'Meron ka na nito.' },
   wAlt: { en: 'Moodeng wearing the {name}', fil: 'Si Moodeng na suot ang {name}' },
   w_salakot: { en: 'salakot', fil: 'salakot' },
   w_jeepney: { en: 'jeepney cap', fil: 'jeepney cap' },
   w_crown: { en: 'flower crown', fil: 'korona ng bulaklak' },
   w_chef: { en: "baker's hat", fil: 'sombrero ng panadero' },
   w_raincoat: { en: 'raincoat', fil: 'kapote' },
   w_jersey: { en: 'jersey', fil: 'jersey' },
   w_barong: { en: 'barong vest', fil: 'barong na vest' },
   w_gradcap: { en: 'graduation cap', fil: 'graduation cap' },
   // Points and prizes (2027-01-02): one list of everything Pandesal can get, a goal, the line after a payout.
   // NEEDS A NATIVE SPEAKER CHECK (all Filipino lines in this block)
   getT: { en: 'What you can get', fil: 'Ano ang makukuha mo' },
   getNow: { en: 'You can get these now', fil: 'Makukuha mo na ngayon' },
   getNext: { en: 'Almost there', fil: 'Kaunti na lang' },
   getNone: { en: 'Nothing yet. {n} more for the {thing}.', fil: 'Wala pa. {n} pa para sa {thing}.' },
   getHow: { en: 'How to get more Pandesal', fil: 'Paano makakuha ng mas maraming Pandesal' },
   goalSet: { en: 'Make this my goal', fil: 'Gawin kong goal' },
   goalMine: { en: 'Your goal', fil: 'Goal mo' },
   /** read aloud */
   goalAria: {
      en: 'Pandesal to spend: {n}. {m} more for your goal, the {thing}',
      fil: 'Pandesal na pang-trade: {n}. {m} pa para sa goal mo, ang {thing}'
   },
   canGet: { en: 'You can get the {thing} now', fil: 'Makukuha mo na ang {thing}' },
   seeIt: { en: 'See it', fil: 'Tingnan' },
   moreFor: { en: '{n} more for the {thing}', fil: '{n} pa para sa {thing}' },
   /** the same words as the races page's link (tansan strings goBakery) */
   goBakery: { en: 'Go to the bakery', fil: 'Pumunta sa panaderya' },
   notOpen: { en: 'Not open yet', fil: 'Hindi pa bukas' },
   onlyJan: { en: 'Only in January', fil: 'Ngayong Enero lang' },
   /** read aloud only: the sheet's close button */
   close: { en: 'Close', fil: 'Isara' }
} satisfies Record<string, Pair>;

export const HUB_STRINGS = {
   title: { en: "Moodeng's place", fil: 'Bahay ni Moodeng' },
   sub: { en: 'A little every day.', fil: 'Kaunti araw-araw.' },
   day: { en: 'Day', fil: 'Araw' },
   hungry: { en: 'She is hungry. Give her a pandesal.', fil: 'Gutom na siya. Bigyan mo ng pandesal.' },
   missed: { en: 'She missed you. Start again today.', fil: 'Na-miss ka niya. Simulan ulit ngayon.' },
   best: { en: 'Your best so far: {n} days in a row.', fil: 'Pinakamahaba mo: {n} araw na sunod-sunod.' },
   fedLine: { en: 'Yum! Day {n}. Come back tomorrow.', fil: 'Sarap! Araw {n}. Balik ka bukas.' },
   keep: { en: 'Day {n} is waiting. Feed her today.', fil: 'Naghihintay ang araw {n}. Pakainin mo siya ngayon.' },
   feed: { en: 'Feed Moodeng', fil: 'Pakainin si Moodeng' },
   fedBtn: { en: 'Fed today', fil: 'Napakain na ngayon' },
   zz: { en: 'She waits for you', fil: 'Hinihintay ka niya' },
   tFeed: { en: 'Feed', fil: 'Pakain' },
   tLesson: { en: 'Lesson', fil: 'Aral' },
   tPlay: { en: 'Play', fil: 'Laro' },
   today: { en: 'Today', fil: 'Ngayon' },
   limit: { en: 'Your limit', fil: 'Limit mo' },
   nice: { en: 'Nice!', fil: 'Ayos!' },
   ok: { en: 'Okay', fil: 'Okay' },
   back: { en: 'Back', fil: 'Bumalik' },
   waiting: { en: 'Your +${a} is waiting', fil: 'Naghihintay ang +${a} mo' },
   /** The same chip while raises are hidden until Claim (switch raise_amount_hidden). */
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
   hWaiting: { en: 'A limit boost is waiting', fil: 'May naghihintay na dagdag sa limit mo' },
   jarT: { en: 'Repay jar', fil: 'Alkansya pambayad' },
   jarPick: { en: 'Pick the day you plan to repay', fil: 'Piliin ang araw na magbabayad ka' },
   jarTile0: { en: 'Pick your day', fil: 'Piliin ang araw mo' },
   jarWeek: { en: 'Set aside this week', fil: 'Itabi ngayong linggo' },
   jarLeft: { en: '{n} more weeks to go', fil: '{n} linggo pa' },
   jarLast: { en: 'Last one!', fil: 'Huli na ito!' },
   jarBtn: { en: 'I set money aside', fil: 'Nagtabi na ako' },
   jarDone: { en: 'Done this week', fil: 'Tapos na ngayong linggo' },
   jarWait: { en: 'Good job. See you next week.', fil: 'Galing. Sa susunod na linggo ulit.' },
   jarReady: { en: 'Ready to repay', fil: 'Handa nang magbayad' },
   jarReady2: { en: 'Your jar is full. Repay on {d}.', fil: 'Puno na ang alkansya mo. Magbayad sa {d}.' },
   jarFirst: { en: 'Pick a day first', fil: 'Pumili muna ng araw' },
   due: { en: 'due date', fil: 'due date' },
   quizT: { en: 'Money lesson of the week', fil: 'Aral sa pera ngayong linggo' },
   quizTile0: { en: '3 quick questions', fil: '3 mabilis na tanong' },
   quizTile1: { en: 'Done this week', fil: 'Tapos na ngayong linggo' },
   /** "3 things to know before your call" tile (switch call_lesson). Filipino: NEEDS A NATIVE CHECK. */
   callLessonT: { en: 'Before your call', fil: 'Bago ang call mo' },
   callLessonS: { en: '3 things to know. Play them in 2 minutes.', fil: '3 bagay na dapat alam mo. Laruin sa loob ng 2 minuto.' },
   callLessonDone: { en: 'Done. Play it again anytime.', fil: 'Tapos na. Puwede mong ulitin kahit kailan.' },
   next: { en: 'Next', fil: 'Susunod' },
   finish: { en: 'Finish', fil: 'Tapusin' },
   quizWin: { en: 'Nice! Your luck went up.', fil: 'Ayos! Tumaas ang swerte mo.' },
   /** NEW (the server never says which answers were right) */
   lessonFail: { en: 'Not this time. Read them again and try.', fil: 'Hindi pa ngayon. Basahin ulit at subukan.' },
   /** NEW */
   lessonTries: { en: 'Tries left this week: {n}', fil: 'Natitirang subok ngayong linggo: {n}' },
   /** NEW */
   lessonNoTries: { en: 'A new lesson comes next week.', fil: 'May bagong aral sa susunod na linggo.' },
   /** NEW */
   tryAgain: { en: 'Try again', fil: 'Subukan ulit' },
   /** NEW (CHANGES 29: per-question results after submitting) */
   resRight: { en: 'Right', fil: 'Tama' },
   /** NEW */
   resWrong: { en: 'Not quite', fil: 'Hindi pa tama' },
   quizWin2: { en: 'A new lesson comes next week.', fil: 'May bagong aral sa susunod na linggo.' },
   playT: { en: 'Play', fil: 'Maglaro' },
   /** CHANGED: the server gives no day count for better luck */
   playLine: { en: 'Play on more days this week for better luck', fil: 'Mas maraming araw na laro ngayong linggo, mas swerte' },
   /** the prototype's line, with the server's target (CHANGES 28) */
   playLineN: { en: 'Play {n} days this week for better luck', fil: 'Maglaro nang {n} araw ngayong linggo, mas swerte' },
   playDaysN: { en: '{h} of {n} days', fil: '{h} sa {n} araw' },
   /** CHANGED (no "of 3") */
   playDays: { en: '{n} days this week', fil: '{n} araw ngayong linggo' },
   /** NEW */
   playDays1: { en: '1 day this week', fil: '1 araw ngayong linggo' },
   playBtn: { en: 'Play {g}', fil: 'Laruin ang {g}' },
   playWait: { en: 'Today is counted. Come back tomorrow.', fil: 'Bilang na ang araw na ito. Balik ka bukas.' },
   luck: { en: 'Luck', fil: 'Swerte' },
   luck1: { en: 'Good', fil: 'Maganda' },
   luck2: { en: 'Better', fil: 'Mas maganda' },
   luck3: { en: 'Best', fil: 'Pinakamaganda' },
   whyDays: { en: 'Days you played', fil: 'Mga araw na naglaro ka' },
   whyLesson: { en: 'Lesson this week', fil: 'Aral ngayong linggo' },
   yes: { en: 'Done', fil: 'Tapos na' },
   notyet: { en: 'Not yet', fil: 'Hindi pa' },
   pan: { en: 'Pay on time, earn Pandesal, get luckier.', fil: 'Magbayad on time, kumita ng Pandesal, mas swertehin.' },
   gChomp: { en: 'Shark Chomp', fil: 'Shark Chomp' },
   /** NEW (Shark Chomp as the fifth game, 2026-12-01; FIL: native check): its note while the games switch is on. */
   gFree: { en: 'Free to play', fil: 'Libreng laruin' },
   gMunch: { en: 'Bamboo Munch', fil: 'Bamboo Munch' },
   gBite: { en: "Moodeng's Big Bite", fil: 'Big Bite ni Moodeng' },
   gTug: { en: 'Tug of War', fil: 'Hilahan ng Lubid' },
   gBangka: { en: 'Bangka Race', fil: 'Karera ng Bangka' },
   gPin: { en: 'Aim the coin', fil: 'Itutok ang coin' },
   gBas: { en: 'Basket', fil: 'Basket' },
   boardT: { en: 'Streak board', fil: 'Streak board' },
   boardYou: { en: "You're #{n} this week", fil: '#{n} ka ngayong linggo' },
   boardNone: { en: 'Feed Moodeng today to join the board.', fil: 'Pakainin si Moodeng ngayon para makasali.' },
   boardHow: { en: 'Ranked by days in a row. Nothing else.', fil: 'Ayon sa sunod-sunod na araw. Wala nang iba.' },
   you: { en: 'You', fil: 'Ikaw' },
   days: { en: '{n} days', fil: '{n} araw' },
   day1: { en: '1 day', fil: '1 araw' },
   bakT: { en: 'Trade Pandesal', fil: 'I-trade ang Pandesal' },
   bakS: { en: "Moodeng's Panaderya", fil: 'Panaderya ni Moodeng' },
   altM: { en: 'Moodeng', fil: 'Si Moodeng' },
   /** NEW (the reward amount is only known when it lands): replaces "7 days in a row = 20 Pandesal" */
   feet7: { en: '{n} more days to a Pandesal reward', fil: '{n} araw pa bago ang Pandesal reward' },
   /** NEW (CHANGES 28: the amount is known) */
   feet7a: { en: '{n} more days = {a} Pandesal', fil: '{n} araw pa = {a} Pandesal' },
   /** NEW */
   feet7a1: { en: '1 more day = {a} Pandesal', fil: '1 araw pa = {a} Pandesal' },
   /** NEW */
   feet7one: { en: '1 more day to a Pandesal reward', fil: '1 araw pa bago ang Pandesal reward' },
   panT: { en: '{n} days in a row!', fil: '{n} araw na sunod-sunod!' },
   panLine: { en: 'You fed Moodeng every day. This is for you.', fil: "Pinakain mo si Moodeng araw-araw. Para sa'yo ito." },
   panClaim: { en: 'Claim {n} Pandesal', fil: 'I-claim ang {n} Pandesal' },
   panDone: { en: '{n} Pandesal are yours', fil: "Sa'yo na ang {n} Pandesal" },
   panBal: { en: 'Pandesal to spend: {n}', fil: 'Pandesal na pang-trade: {n}' },
   panUse: { en: "Trade them at Moodeng's Panaderya.", fil: 'I-trade sa Panaderya ni Moodeng.' },
   /** NEW */
   failed: { en: 'That did not work. Tap again.', fil: 'Hindi gumana. I-tap ulit.' },
   /** NEW */
   busy: { en: 'One moment…', fil: 'Sandali lang…' },
   /** NEW */
   closed: { en: 'Nothing here for now.', fil: 'Wala pa rito sa ngayon.' },
   // NEW (play entry: the dashboard card + the Account row). Filipino: DRAFT, native check needed.
   peTitle: { en: 'Play & earn Pandesal', fil: 'Maglaro at kumita ng Pandesal' },
   peLine: {
      en: "Race Moodeng's friends. Win Pandesal for your Moodeng.",
      fil: 'Makipagkarera sa mga kaibigan ni Moodeng. Manalo ng Pandesal para sa Moodeng mo.'
   },
   pePlay: { en: 'Play', fil: 'Maglaro' },
   peLeft: { en: '{n} plays left today', fil: '{n} laro pa ngayong araw' },
   peLeftOne: { en: '{n} play left today', fil: '{n} laro pa ngayong araw' },
   peDone: { en: 'Come back tomorrow', fil: 'Balik ka bukas' },
   peGames: { en: 'Games', fil: 'Mga laro' },
   // Moodeng's place (2027-01-01): the door on the dashboard, her room, the things for it, the trophies.
   // NEEDS A NATIVE SPEAKER CHECK (all Filipino lines in this block)
   visit: { en: 'Visit Moodeng', fil: 'Bisitahin si Moodeng' },
   raceT: { en: 'Races', fil: 'Mga karera' },
   raceS: { en: "Race Moodeng's friends", fil: 'Makipagkarera sa mga kaibigan ni Moodeng' },
   roomAlt: { en: "Moodeng's room", fil: 'Kwarto ni Moodeng' },
   mooTap: { en: 'Moodeng. Tap to make her giggle', fil: 'Si Moodeng. Pindutin para mapatawa siya' },
   mooAsleep: { en: 'Moodeng is asleep', fil: 'Tulog si Moodeng' },
   roomT: { en: 'For her room', fil: 'Para sa kwarto niya' },
   roomGet: { en: 'Get it', fil: 'Kunin' },
   roomIn: { en: 'In her room', fil: 'Nasa kwarto na niya' },
   roomThanks: { en: 'Thank you! Look at my room.', fil: 'Salamat! Tingnan mo ang kwarto ko.' },
   roomAll: { en: 'See everything', fil: 'Tingnan lahat' },
   roomFull: { en: 'She has everything now. Her room is lovely.', fil: 'Kumpleto na siya. Ang ganda ng kwarto niya.' },
   r_mat: { en: 'woven mat', fil: 'banig' },
   r_sampaguita: { en: 'sampaguita in a jar', fil: 'sampaguita sa garapon' },
   r_plant: { en: 'house plant', fil: 'halaman' },
   r_curtains: { en: 'curtains', fil: 'kurtina' },
   r_fan: { en: 'electric fan', fil: 'electric fan' },
   r_radio: { en: 'radio', fil: 'radyo' },
   r_capiz: { en: 'capiz lamp', fil: 'capiz na ilaw' },
   r_rattan: { en: 'rattan chair', fil: 'silyang rattan' },
   r_painting: { en: 'painting', fil: 'painting' },
   r_fishbowl: { en: 'fish bowl', fil: 'fish bowl' },
   // 2027-01-02. NEEDS A NATIVE SPEAKER CHECK (down to the prizes)
   r_wateringcan: { en: 'watering can', fil: 'pandilig' },
   r_cushion: { en: 'floor cushion', fil: 'unan sa sahig' },
   r_clock: { en: 'wall clock', fil: 'orasan' },
   r_lights: { en: 'string of lights', fil: 'mga ilaw na nakasabit' },
   r_guitar: { en: 'guitar', fil: 'gitara' },
   r_kitten: { en: 'sleeping kitten', fil: 'kuting na tulog' },
   r_alkansya: { en: 'alkansya shelf', fil: 'estante at alkansya' },
   r_sewing: { en: 'sewing machine', fil: 'makinang panahi' },
   r_fruits: { en: 'basket of round fruits', fil: 'basket ng bilog na prutas' },
   r_breadbasket: { en: 'basket of pandesal', fil: 'basket ng pandesal' },
   r_pugon: { en: 'little clay oven', fil: 'munting pugon' },
   r_goldpin: { en: 'golden rolling pin', fil: 'gintong rolling pin' },
   priT: { en: 'Earned by playing', fil: 'Nakuha sa paglalaro' },
   priStars: { en: '{n} stars', fil: '{n} bituin' },
   priWins: { en: '{n} race wins', fil: '{n} panalo sa karera' },
   priStarsMore: { en: '{n} more stars to earn this', fil: '{n} bituin pa para makuha ito' },
   priStarsMore1: { en: '1 more star to earn this', fil: '1 bituin pa para makuha ito' },
   priWinsMore: { en: '{n} more wins to earn this', fil: '{n} panalo pa para makuha ito' },
   priWinsMore1: { en: '1 more win to earn this', fil: '1 panalo pa para makuha ito' },
   troT: { en: 'Earned by paying on time', fil: 'Nakuha sa pagbabayad on time' },
   troNext: { en: 'Pay on time to earn this', fil: 'Magbayad on time para makuha ito' },
   tro1: { en: 'First time', fil: 'Unang beses' },
   tro3: { en: '3 in a row', fil: '3 sunod-sunod' },
   tro5: { en: '5 in a row', fil: '5 sunod-sunod' },
   tro10: { en: '10 in a row', fil: '10 sunod-sunod' }
} satisfies Record<string, Pair>;

export type BakeryKey = keyof typeof BAKERY_STRINGS;
export type HubKey = keyof typeof HUB_STRINGS;

/** Fill {name} placeholders. A missing value leaves the placeholder visible (tests catch it). */
export const fill = (s: string, v?: Record<string, string | number>): string =>
   v ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m)) : s;

export const pdlLang = (locale: string | undefined | null): PdlLang => (locale === 'fil' ? 'fil' : 'en');

export const bt = (lang: PdlLang, key: BakeryKey, v?: Record<string, string | number>) => fill(BAKERY_STRINGS[key][lang], v);
export const ht = (lang: PdlLang, key: HubKey, v?: Record<string, string | number>) => fill(HUB_STRINGS[key][lang], v);

/** Dollars as the screens show them: whole numbers bare, cents only when there are cents. */
export const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
