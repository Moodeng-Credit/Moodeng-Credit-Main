// Cash-out help on Messenger, right after a loan is funded (George, 2026-11-15).
//
// Why: borrowers got "your loan is funded" and then asked "how do I transfer my funds? usdc or usdt?
// kinda confused what to click". So the funded message now ends with one question, "How will you cash
// out?", and a reply of 1 or 2 (or the name: GCrypto, PDAX) gets that way's steps, with the
// exact coin + network to pick. The coin is always USDC. Our wallet is on Base, so exchange apps must
// receive "USDC" on the "Base" network. Every reply says what NOT to pick (USDT, Ethereum), since a
// wrong network can lose the money. Send to Maya is off for everyone (2026-11-29): "Maya" (or a "4" from
// an older 4-way menu) gets the two ways back, with no "not open yet" wording.
//
// Bank QR ended with Stableyard (2026-12-11) and left this menu on 2026-12-15. "QR" (or a "1" from the old menu)
// is told so and gets the two ways. The old menu was 1 QR, 2 GCrypto, 3 PDAX, so a loan funded before
// TWO_WAY_MENU_FROM keeps those numbers: its "2" must never get PDAX's steps.
//
// Numbers only count for a few days after a funded loan (a "2" later could be anything); the names
// for two weeks. Plain "bank" / "gcash" are not answers: funded borrowers write those to support too.
// Filipino (Taglish) for borrowers whose account language is 'fil'. Never for Indonesia (Walt, not pesos).
//
// First loan (George, 2026-11-16): the old 1–4 menu confused new borrowers (one replied "1 2 3 4"). So a
// first loan gets one recommendation, GCrypto, and "Reply YES" for its steps. YES / OK / OO / GO / HOW,
// or a whole-list reply like "1 2 3" (or "1 2 3 4"), count as "show me GCrypto" within the number window. Repeat
// borrowers keep the menu. The steps' footers name the ways (GCrypto, PDAX), not numbers.
import { sendMessengerMessage, type MessengerCard } from './sendpulse.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type CashOutChoice = 'own' | 'qr' | 'gcrypto' | 'pdax' | 'maya';
export type CashOutLang = 'en' | 'fil';

const SITE = 'https://moodeng.app';
export const CASH_OUT_URL = `${SITE}/withdraw`;
// Loans funded from here on got the two-way menu (1 GCrypto, 2 PDAX); earlier ones the old one with Bank QR first.
export const TWO_WAY_MENU_FROM = Date.parse('2026-12-15T06:45:00Z');
// Loans funded from here on were told our own cash-out is the recommended one, so their "YES" asks for ITS steps; an
// earlier "YES" answers a message that recommended GCrypto.
export const OWN_FIRST_FROM = Date.parse('2027-01-02T16:00:00Z');
// How long after funding a bare "1"–"4" is read as an answer to the question.
const NUMBER_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
// How long after funding a name (GCrypto, PDAX; "QR" and "Maya" get the two ways) is read as an answer.
const NAME_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

// Our own cash-out is the recommended one for everyone (George, 2027-01-02). It is the first choice on the Cash out page;
// when it is not there for somebody (too little in the wallet, nobody pays today), the first choice is another way that
// also ends in their GCash or bank, so "the first choice" stays true for everyone.
export const CASH_OUT_QUESTION =
   '💸 To turn it into pesos, tap Cash out and pick the first choice, “Recommended”. The pesos go to your bank account or GCash.\n\n' +
   'Or do it yourself in an app:\n' +
   '1️⃣ GCrypto (in GCash)\n' +
   '2️⃣ PDAX (to your bank or GCash)\n\n' +
   'Reply 1 or 2 for those steps, or YES for the recommended one.';

export const CASH_OUT_QUESTION_FIL =
   '💸 Para gawing pesos, i-tap ang Cash out at piliin ang una, “Recommended”. Papasok ang pesos sa bank account o GCash mo.\n\n' +
   'O ikaw mismo ang gagawa sa app:\n' +
   '1️⃣ GCrypto (sa GCash)\n' +
   '2️⃣ PDAX (sa bank o GCash mo)\n\n' +
   'Sagot ka ng 1 o 2 para sa steps nila, o YES para sa recommended.';

export const CASH_OUT_QUESTION_FIRST =
   '💸 To turn it into pesos, tap Cash out and pick the first choice, “Recommended”. The pesos go to your bank account or GCash.\n\n' +
   'Reply YES and I’ll show you exactly what to tap.\n\n' +
   `Cash out here 👉 ${CASH_OUT_URL}`;

export const CASH_OUT_QUESTION_FIRST_FIL =
   '💸 Para gawing pesos, i-tap ang Cash out at piliin ang una, “Recommended”. Papasok ang pesos sa bank account o GCash mo.\n\n' +
   'Sagot ka ng YES at ipapakita ko kung ano ang ita-tap.\n\n' +
   `Mag-cash out dito 👉 ${CASH_OUT_URL}`;

/** The question after the funded message: our own way on a first loan, the same with the menu after. */
export const cashOutQuestion = (lang: CashOutLang, firstLoan = false) =>
   firstLoan ? (lang === 'fil' ? CASH_OUT_QUESTION_FIRST_FIL : CASH_OUT_QUESTION_FIRST) : lang === 'fil' ? CASH_OUT_QUESTION_FIL : CASH_OUT_QUESTION;

// The funded card's second button.
export const CASH_OUT_BUTTON = { title: '💸 How to cash out', url: CASH_OUT_URL };

/** Our own spoken video of the whole way (George, 2026-12-28), opened in their language; the page
 *  (public/cash-out-video.html) has Tagalog and English, so a wrong guess is one tap away. */
export const cashOutVideoUrl = (app: 'gcrypto' | 'pdax', lang: CashOutLang) => `${SITE}/watch/${app}/${lang}`;
export const watchButton = (app: 'gcrypto' | 'pdax', lang: CashOutLang) => ({
   title: lang === 'fil' ? '▶️ Panoorin' : '▶️ Watch how',
   url: cashOutVideoUrl(app, lang)
});

const NAMES: Array<[RegExp, CashOutChoice]> = [
   [/^(bank\s*)?qr(\s*code)?$/, 'qr'],
   [/^g\s*crypto$/, 'gcrypto'],
   [/^pdax$/, 'pdax'],
   [/^maya$|^paymaya$/, 'maya']
];
// "3" and "4" aren't on the two-way menu: they get the two ways back.
const NUMBERS: Record<string, CashOutChoice> = { '1': 'gcrypto', '2': 'pdax', '3': 'maya', '4': 'maya' };
const OLD_MENU_NUMBERS: Record<string, CashOutChoice> = { '1': 'qr', '2': 'gcrypto', '3': 'pdax', '4': 'maya' };
// "Yes, show me": the answer to the way the funded message recommended. Read like a number (few days only).
const YES = /^(yes|yes po|yep|yeah|ya|oo|opo|oo po|sige|ok|okay|okey|go|how|paano)$/;
// The whole list typed back ("1 2", or an older menu's "1 2 3", "123", "1 2 3 4"): they didn't get it, so
// show the recommended way.
const ALL_NUMBERS = /^1(\s*[,/\s]\s*2|\s*[,/\s]?\s*2\s*[,/\s]?\s*3(\s*[,/\s]?\s*4)?)$/;

/**
 * The way they picked, from their message: a number ('number') or a name ('name'); null if neither.
 * oldMenu: their loan was funded before TWO_WAY_MENU_FROM, so numbers mean the old menu's ways.
 * ownFirst: funded from OWN_FIRST_FROM on, so "yes" means our own cash-out.
 */
export const parseCashOutChoice = (
   text: string,
   oldMenu = false,
   ownFirst = false
): { choice: CashOutChoice; by: 'number' | 'name' } | null => {
   const t = text
      .trim()
      .toLowerCase()
      .replace(/[.!?。]+$/, '')
      .replace(/[⃣️]/g, '') // 1️⃣ → 1
      .trim();
   const numbers = oldMenu ? OLD_MENU_NUMBERS : NUMBERS;
   if (numbers[t]) return { choice: numbers[t], by: 'number' };
   if (YES.test(t) || ALL_NUMBERS.test(t)) return { choice: ownFirst ? 'own' : 'gcrypto', by: 'number' };
   for (const [re, choice] of NAMES) if (re.test(t)) return { choice, by: 'name' };
   return null;
};

const NOT_THESE =
   '⚠️ You’ll see many USDCs (Ethereum, Avalanche, Solana…). Tap only USD Coin (Base). Not USDT, not Ethereum. The wrong one can lose your money.';
const FOOTER = '\n\nStuck? Send a screenshot here and we’ll help 🦛\nAnother way? Reply GCrypto or PDAX.';
const NOT_THESE_FIL =
   '⚠️ Maraming USDC ang lalabas (Ethereum, Avalanche, Solana…). USD Coin (Base) lang ang i-tap. Hindi USDT, hindi Ethereum. Pwedeng mawala ang pera mo sa mali.';
const FOOTER_FIL = '\n\nNa-stuck? Mag-send ng screenshot dito, tutulungan ka namin 🦛\nIbang paraan? Sagot ng GCrypto o PDAX.';

const FIL_TEXT: Record<CashOutChoice, string> = {
   own:
      '🏦 Sa bank account o GCash mo:\n\n' +
      '1. Sa Moodeng, i-tap ang Cash out, tapos ang una: “To your bank account”.\n' +
      '2. Piliin ang GCash o ang bank mo.\n' +
      '3. I-type ang pangalan at number ng sarili mong account. I-check mabuti: baka hindi na maibalik ang perang naipadala sa maling number.\n' +
      '4. I-tap ang “Send to my GCash” (o ang bank mo). Papasok ang pesos sa account mo.\n\n' +
      'Mano-mano itong ginagawa ng isang tao sa team namin, kaya kapag gabi, puwedeng abutin hanggang umaga.\n\n' +
      'Hindi mo ito nakikita? Sagot ng GCrypto o PDAX para sa ibang paraan.\n' +
      'Na-stuck? Mag-send ng screenshot dito, tutulungan ka namin 🦛',
   qr:
      '🏦 Wala na ang Bank QR. Pero puwede pa ring pumasok ang pesos sa bank mo gamit ang PDAX.\n\n' +
      '📱 GCrypto (sa GCash)\n' +
      '📈 PDAX (sa bank o GCash mo)\n\n' +
      'Sagot ng GCrypto o PDAX at ipapakita ko kung ano ang ita-tap.\n\n' +
      'Na-stuck? Mag-send ng screenshot dito, tutulungan ka namin 🦛',
   gcrypto:
      '📱 GCrypto (sa GCash). Ang loan mo ay USDC sa Base network.\n\n' +
      '1. GCash → GCrypto (kailangan fully verified ang GCash mo).\n' +
      '2. I-search ang USDC at i-tap ang USD Coin (Base). Tapos Receive.\n' +
      '3. I-copy ang address.\n' +
      '4. Sa Moodeng, tap Cash out → GCrypto, i-paste at i-send.\n' +
      '5. Pagdating: GCrypto → Trade → Sell USDC (Base) para sa pesos.\n' +
      '6. Peso Balance → Withdraw, papasok ang pesos sa GCash wallet mo.\n\n' +
      NOT_THESE_FIL +
      FOOTER_FIL,
   pdax:
      '📈 PDAX. Ang loan mo ay USDC sa Base network.\n\n' +
      '1. PDAX → Portfolio → USDC → Receive (Deposit).\n' +
      '2. Network: Base (USDCBASE sa PDAX). Hindi plain USDC.\n' +
      '3. I-copy ang address.\n' +
      '4. Sa Moodeng, tap Cash out → PDAX, i-paste at i-send.\n' +
      '5. Tingnan muna ang peso (PHP) balance: madalas ginagawa na itong pesos ng PDAX. USDC pa rin? Markets → USDCBASE/PHP → Sell.\n' +
      '6. Portfolio → Cash out → piliin ang bank o GCash mo.\n\n' +
      NOT_THESE_FIL +
      FOOTER_FIL,
   maya:
      '💸 Puwede kang mag-cash out sa 2 paraan:\n\n' +
      '📱 GCrypto (sa GCash)\n' +
      '📈 PDAX (sa bank o GCash mo)\n\n' +
      'Sagot ng GCrypto o PDAX at ipapakita ko kung ano ang ita-tap.\n\n' +
      'Na-stuck? Mag-send ng screenshot dito, tutulungan ka namin 🦛'
};

/** The steps for one way, plus a card with its buttons. */
export const buildCashOutReply = (choice: CashOutChoice, lang: CashOutLang = 'en'): { text: string; card: MessengerCard } => {
   const reply = buildEnglishReply(choice);
   if (lang !== 'fil') return reply;
   const card = choice === 'gcrypto' || choice === 'pdax' ? { ...reply.card, moreButtons: [watchButton(choice, 'fil')] } : reply.card;
   return { text: FIL_TEXT[choice], card };
};

const buildEnglishReply = (choice: CashOutChoice): { text: string; card: MessengerCard } => {
   switch (choice) {
      case 'own':
         return {
            text:
               '🏦 To your bank account or GCash:\n\n' +
               '1. In Moodeng tap Cash out, then the first choice: “To your bank account”.\n' +
               '2. Pick GCash or your bank.\n' +
               '3. Type the name and number of your own account. Check it well: money sent to a wrong number may not come back.\n' +
               '4. Tap “Send to my GCash” (or your bank). The pesos go to your account.\n\n' +
               'A person on our team does this by hand, so at night it can take until morning.\n\n' +
               'Don’t see it? Reply GCrypto or PDAX for another way.\n' +
               'Stuck? Send a screenshot here and we’ll help 🦛',
            card: { title: 'To your bank account or GCash', button: { title: 'Cash out now', url: CASH_OUT_URL } }
         };
      case 'qr':
         // Bank QR ended on 2026-12-11: say so, then the two ways (PDAX is the one that reaches a bank).
         return {
            text:
               '🏦 Bank QR has ended. You can still get pesos in your bank with PDAX.\n\n' +
               '📱 GCrypto (in GCash)\n' +
               '📈 PDAX (to your bank or GCash)\n\n' +
               'Reply GCrypto or PDAX and I’ll show you exactly what to tap.\n\n' +
               'Stuck? Send a screenshot here and we’ll help 🦛',
            card: { title: 'Cash out to pesos', button: { title: 'Cash out now', url: CASH_OUT_URL } }
         };
      case 'gcrypto':
         return {
            text:
               '📱 GCrypto (in GCash). Your loan is USDC on the Base network.\n\n' +
               '1. GCash → GCrypto (you need a fully verified GCash).\n' +
               '2. Search USDC and tap the one that says USD Coin (Base). Then Receive.\n' +
               '3. Copy the address.\n' +
               '4. In Moodeng tap Cash out → GCrypto, paste it and send.\n' +
               '5. When it arrives: GCrypto → Trade → Sell USDC (Base) for pesos.\n' +
               '6. Peso Balance → Withdraw, and the pesos go to your GCash wallet.\n\n' +
               NOT_THESE +
               FOOTER,
            card: {
               title: 'GCrypto: USDC on Base',
               button: { title: 'Cash out now', url: CASH_OUT_URL },
               moreButtons: [watchButton('gcrypto', 'en')]
            }
         };
      case 'pdax':
         return {
            text:
               '📈 PDAX. Your loan is USDC on the Base network.\n\n' +
               '1. PDAX → Portfolio → USDC → Receive (Deposit).\n' +
               '2. Network: Base (PDAX shows it as USDCBASE). Not plain USDC.\n' +
               '3. Copy the address.\n' +
               '4. In Moodeng tap Cash out → PDAX, paste it and send.\n' +
               '5. Check your peso (PHP) balance first: PDAX often turns it into pesos for you. Still USDC? Markets → USDCBASE/PHP → Sell.\n' +
               '6. Portfolio → Cash out → pick your bank or GCash.\n\n' +
               NOT_THESE +
               FOOTER,
            card: {
               title: 'PDAX: USDC on Base',
               button: { title: 'Cash out now', url: CASH_OUT_URL },
               moreButtons: [watchButton('pdax', 'en')]
            }
         };
      case 'maya':
         // Send to Maya is off: answer with the two ways (no Maya steps, no "not open yet").
         return {
            text:
               '💸 You can cash out 2 ways:\n\n' +
               '📱 GCrypto (in GCash)\n' +
               '📈 PDAX (to your bank or GCash)\n\n' +
               'Reply GCrypto or PDAX and I’ll show you exactly what to tap.\n\n' +
               'Stuck? Send a screenshot here and we’ll help 🦛',
            card: { title: 'Cash out to pesos', button: { title: 'Cash out now', url: CASH_OUT_URL } }
         };
   }
};

/** True when the message picked a cash-out way and we answered it (so it isn't also a support ticket). */
export const handleCashOutMessage = async (svc: Svc, userId: string, contactId: string, text: string): Promise<boolean> => {
   try {
      if (!parseCashOutChoice(text)) return false;
      // Only borrowers with a funded loan; a bare number only within a few days of funding, a name two weeks.
      const { data } = await svc
         .from('loans')
         .select('funded_at')
         .eq('borrower_user_id', userId)
         .not('funded_at', 'is', null)
         .order('funded_at', { ascending: false })
         .limit(1);
      const fundedAt = (data as Array<{ funded_at: string }> | null)?.[0]?.funded_at;
      if (!fundedAt) return false;
      // Numbers mean what they meant on the menu this loan's message showed.
      const parsed = parseCashOutChoice(
         text,
         Date.parse(fundedAt) < TWO_WAY_MENU_FROM,
         Date.parse(fundedAt) >= OWN_FIRST_FROM
      );
      if (!parsed) return false;
      if (Date.now() - Date.parse(fundedAt) > (parsed.by === 'number' ? NUMBER_WINDOW_MS : NAME_WINDOW_MS)) return false;
      const { data: user } = await svc.from('users').select('market, preferred_locale').eq('id', userId).maybeSingle();
      if ((user as { market?: string | null } | null)?.market === 'ID') return false;
      const lang: CashOutLang = (user as { preferred_locale?: string | null } | null)?.preferred_locale === 'fil' ? 'fil' : 'en';

      const res = await sendMessengerMessage(contactId, { ...buildCashOutReply(parsed.choice, lang), answers: true });
      console.log(`messenger-cashout-help: ${parsed.choice} → ${res.ok ? 'sent' : `not sent (${res.reason})`}`);
      return res.ok;
   } catch (err) {
      console.error('messenger-cashout-help: failed', err instanceof Error ? err.message : err);
      return false;
   }
};
