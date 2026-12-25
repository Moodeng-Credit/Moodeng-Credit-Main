import type { LocalizedText } from '@/components/mecha/stepContext';


// The Moodeng help center content — the pre-arranged answers behind /help.
//
// SOURCE OF TRUTH. Every answer here is a condensed, faithful version of the
// content the team already maintains and has vetted:
//
//   tools/support-knowledge/troubleshooting.md   (real Messenger/Telegram fixes)
//   src/views/support/data/faqs.ts               (public FAQ)
//   src/views/support/data/guides.ts             (help-center guides)
//
// Nothing here is invented. When a fact changes, change it in those files first,
// then mirror it here, so the help center, the guides and the support bot can
// never drift apart.
//
// COPY RULES (carried over from troubleshooting.md, keep them):
//   - The ID check is always "Verify Your ID" — never "KYC", "Didit", "eID".
//   - We are not a financial adviser. How-to and product answers only; never
//     tell anyone whether to hold or sell crypto.
//   - Always: send USDC on the Base network. Wrong network = lost funds.
//   - A Base Account is seedless. We never ask for a seed / recovery phrase.

export type HelpCategoryId = 'getting-started' | 'verify' | 'wallet' | 'money-in' | 'cash-out' | 'credit' | 'writing-request' | 'safety';

export interface HelpCategory {
   id: HelpCategoryId;
   emoji: string;
   label: LocalizedText;
   blurb: LocalizedText;
}

export const HELP_CATEGORIES: HelpCategory[] = [
   {
      id: 'getting-started',
      emoji: '🚀',
      label: { en: 'Getting started', fil: 'Pagsisimula' },
      blurb: { en: 'What Moodeng is and how your first loan works', fil: 'Ano ang Moodeng at paano ang unang loan mo' }
   },
   {
      id: 'verify',
      emoji: '🪪',
      label: { en: 'Verify your ID', fil: 'I-verify ang ID mo' },
      blurb: { en: 'The quick check that unlocks borrowing', fil: 'Ang mabilis na check para makahiram' }
   },
   {
      id: 'wallet',
      emoji: '🔗',
      label: { en: 'Wallet: Instant or Base', fil: 'Wallet: Instant o Base' },
      blurb: { en: 'Set up, connect, and fix wallet problems', fil: 'I-set up, ikonekta, at ayusin ang wallet' }
   },
   {
      id: 'money-in',
      emoji: '💸',
      label: { en: 'Adding & repaying USDC', fil: 'Pagdagdag at pagbabayad ng USDC' },
      blurb: { en: 'Fund your wallet and repay your loan', fil: 'Lagyan ng pondo ang wallet mo at bayaran ang loan' }
   },
   {
      id: 'cash-out',
      emoji: '🏦',
      label: { en: 'Cashing out', fil: 'Pag-cash out' },
      blurb: { en: 'Turn USDC into pesos in your bank', fil: 'Gawing piso ang USDC sa bank mo' }
   },
   {
      id: 'credit',
      emoji: '📈',
      label: { en: 'Credit & Pandesal points', fil: 'Credit at Pandesal points' },
      blurb: { en: 'Grow your limit and your reputation', fil: 'Palakihin ang limit at reputasyon mo' }
   },
   {
      id: 'writing-request',
      emoji: '✍️',
      label: { en: 'Writing a loan request', fil: 'Pagsulat ng loan request' },
      blurb: { en: 'Get your request approved and funded', fil: 'Para ma-approve at mapondohan ang request mo' }
   },
   {
      id: 'safety',
      emoji: '🛡️',
      label: { en: 'Safety & your account', fil: 'Kaligtasan at account mo' },
      blurb: { en: 'Staying safe, and what happens if a loan is unpaid', fil: 'Manatiling ligtas, at kapag hindi nabayaran ang loan' }
   }
];

export interface HelpTopic {
   id: string;
   category: HelpCategoryId;
   emoji: string;
   title: LocalizedText;
   subtitle: LocalizedText;
   /** The question this answers. Sent to the agent as context and pre-filled into Telegram. */
   question: LocalizedText;
   /** Prose answer, shown above any steps. Use for explainers. */
   intro?: LocalizedText;
   /** Ordered steps, shown as a numbered list. Use for how-tos. */
   steps?: { en: string[]; fil: string[] };
   /** The one thing people get wrong here. Rendered as a callout. */
   watchOut?: LocalizedText;
   /** Link to the in-app guide with the long version. */
   guide?: { path: string; label: LocalizedText };
   /** Extra search terms not already in the title/question. */
   keywords?: string[];
   /** Only for a borrower who has the "Your request" card (switch request_status_card). */
   needsRequestCard?: boolean;
}

/** The answers this reader gets: nothing about a card they don't have. Pure. */
export const helpTopicsFor = (hasRequestCard: boolean): HelpTopic[] =>
   HELP_TOPICS.filter((topic) => hasRequestCard || !topic.needsRequestCard);

// The "will probably go up" lines, in every language below: NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
export const HELP_TOPICS: HelpTopic[] = [
   // ─── Getting started ──────────────────────────────────────────────────────
   {
      id: 'what-is-moodeng',
      category: 'getting-started',
      emoji: '🦛',
      title: { en: 'What is Moodeng Credit?', fil: 'Ano ang Moodeng Credit?' },
      subtitle: { en: 'Small USDC loans that build your credit', fil: 'Maliliit na USDC loan na bumubuo ng credit mo' },
      question: { en: 'What is Moodeng Credit and how does it work?', fil: 'Ano ang Moodeng Credit at paano ito gumagana?' },
      intro: {
         en: 'Moodeng Credit lets you request short-term loans in USDC while earning Pandesal points linked to your wallet. You post a request, a moo-lender funds it directly to your wallet, and you repay on or before the date you set. Every on-time repayment earns Pandesal points, and after a loan at your full limit repaid on time, your limit will probably go up — so you start small and grow as you prove reliable. Your reputation is tied to your wallet, so it travels with you rather than being locked inside one app.',
         fil: 'Sa Moodeng Credit, puwede kang humiram ng short-term loan sa USDC habang nag-iipon ng Pandesal points na nakakabit sa wallet mo. Magpo-post ka ng request, popondohan ito ng moo-lender diretso sa wallet mo, at babayaran mo ito sa o bago ang petsang itinakda mo. Bawat on-time na bayad ay nagdadagdag ng Pandesal points, at kapag nabayaran mo nang on time ang loan na katumbas ng buong limit mo, malamang tataas ang limit mo — kaya maliit ang simula at lalaki ito habang pinapatunayan mong maaasahan ka. Nakakabit sa wallet mo ang reputasyon mo, kaya dala mo ito kahit saan sa halip na nakakulong sa iisang app.'
      },
      guide: {
         path: '/learn/how-to-request-your-first-loan',
         label: { en: 'How to request your first loan', fil: 'Paano mag-request ng unang loan mo' }
      },
      keywords: ['about', 'what is', 'overview', 'how it works']
   },
   {
      id: 'first-loan',
      category: 'getting-started',
      emoji: '📝',
      title: { en: 'Request your first loan', fil: 'I-request ang unang loan mo' },
      subtitle: { en: 'Account → wallet → verify → request', fil: 'Account → wallet → verify → request' },
      question: { en: 'How do I request my first loan?', fil: 'Paano mag-request ng unang loan?' },
      steps: {
         en: [
            'Create your account with a username, email, and password.',
            'Tap "Apply for a loan" to start.',
            'Tap "Create Instant Wallet" — your wallet is created straight from your Moodeng login, no app needed. (Prefer a Base Account? Set one up at account.base.app and connect it instead.)',
            'Tap "Verify Yourself" and complete "Verify Your ID" — about 3 minutes.',
            'Open the Request Board and set your amount (up to your limit), repayment date, and a clear reason.'
         ],
         fil: [
            'Gumawa ng account gamit ang username, email, at password.',
            'I-tap ang "Mag-apply ng loan" para magsimula.',
            'I-tap ang "Gumawa ng Instant Wallet" — gagawin ang wallet mo diretso mula sa Moodeng login mo, walang app na kailangan. (Mas gusto mo ng Base Account? Gumawa nito sa account.base.app at iyon na lang ang ikonekta.)',
            'I-tap ang "I-verify ang sarili mo" at kumpletuhin ang "I-verify ang ID mo" — mga 3 minuto.',
            'Buksan ang Request Board at itakda ang halaga (hanggang sa limit mo), petsa ng bayad, at malinaw na dahilan.'
         ]
      },
      watchOut: {
         en: 'Signing up and verifying are two separate steps. You cannot post a request until "Verify Your ID" is done.',
         fil: 'Magkaibang hakbang ang pag-sign up at pag-verify. Hindi ka makaka-post ng request hangga\'t hindi tapos ang "I-verify ang ID mo".'
      },
      guide: { path: '/learn/how-to-request-your-first-loan', label: { en: 'Full walkthrough', fil: 'Buong gabay' } },
      keywords: ['start', 'begin', 'apply', 'new']
   },
   {
      id: 'is-it-free',
      category: 'getting-started',
      emoji: '🆓',
      title: { en: 'Does Moodeng charge fees?', fil: 'May bayad ba ang Moodeng?' },
      subtitle: { en: 'No platform fees, no gas on Base', fil: 'Walang platform fee, walang gas sa Base' },
      question: { en: 'Does Moodeng charge any fees?', fil: 'May sinisingil bang bayad ang Moodeng?' },
      intro: {
         en: 'No. Moodeng is free to use — no platform fees on borrowing or lending, no subscriptions, no setup costs. 100% of what a moo-lender funds reaches you, and 100% of your repayment reaches the moo-lender. Network fees (gas) are also zero when you use your Instant Wallet or a Base Account on Base. The only cost is the interest rate the borrower offers, and that goes entirely to the moo-lender, not to us.',
         fil: 'Wala. Libre ang Moodeng — walang platform fee sa paghiram o pagpapahiram, walang subscription, walang setup cost. 100% ng pinondohan ng moo-lender ay napupunta sa iyo, at 100% ng bayad mo ay napupunta sa moo-lender. Wala ring network fee (gas) kapag Instant Wallet o Base Account sa Base ang gamit. Ang tanging gastos ay ang interes na inaalok ng borrower, at napupunta iyon nang buo sa moo-lender, hindi sa amin.'
      },
      keywords: ['cost', 'price', 'fee', 'charge', 'free', 'gas']
   },
   {
      id: 'small-loans',
      category: 'getting-started',
      emoji: '🪙',
      title: { en: 'Can I get a small loan?', fil: 'Puwede ba ang maliit na loan?' },
      subtitle: { en: 'Yes — this is built for small loans', fil: 'Oo — para dito ginawa ang Moodeng' },
      question: { en: 'Can I get a small loan with Moodeng?', fil: 'Puwede ba akong makakuha ng maliit na loan?' },
      intro: {
         en: 'Yes — small loans are exactly what Moodeng is for. Your first loan is small, with no minimum amount, no subscription, and no fees. You request what you need up to your current limit (in the Philippines every loan is 30 days with a flat 10%), and moo-lenders decide whether to fund you. Pay back a full-limit loan on time and your limit will probably go up little by little, so you can start small and grow into larger loans only when you are ready.',
         // NEEDS A NATIVE SPEAKER CHECK (2026-11-30) (the sentence about the limit)
         fil: 'Oo — para talaga sa maliliit na loan ginawa ang Moodeng. Maliit ang una mong loan, walang minimum na halaga, walang subscription, at walang fee. Ire-request mo ang kailangan mo hanggang sa limit mo ngayon (sa Pilipinas, 30 araw at flat na 10% ang bawat loan), at ang mga moo-lender ang magpapasya kung popondohan ka. Bayaran on time ang full-limit loan at malamang tataas ang limit mo nang paunti-unti, kaya puwede kang magsimula sa maliit at kumuha lang ng mas malalaking loan kapag handa ka na.'
      },
      keywords: ['minimum', 'smallest', 'first loan amount']
   },

   // ─── Verify your ID ───────────────────────────────────────────────────────
   {
      id: 'verify-id',
      category: 'verify',
      emoji: '🪪',
      title: { en: 'Verify your ID', fil: 'I-verify ang ID mo' },
      subtitle: { en: 'The quick 3-minute check', fil: 'Mabilis na 3-minutong check' },
      question: { en: 'How do I verify my ID?', fil: 'Paano i-verify ang ID ko?' },
      steps: {
         en: [
            'In the app, tap "Verify Yourself".',
            'Choose "Verify Your ID" — a photo of your national ID plus a selfie. Have good, even lighting.',
            'Already use World App? You can choose "Verify with World ID" instead.',
            'Most checks finish within minutes. If yours needs a human review, we notify you as soon as it is done — usually within a few hours, at most 1 business day.'
         ],
         fil: [
            'Sa app, i-tap ang "I-verify ang sarili mo".',
            'Piliin ang "I-verify ang ID mo" — photo ng national ID mo at isang selfie. Siguraduhing maliwanag at pantay ang ilaw.',
            'Gumagamit ka na ng World App? Puwede mong piliin ang "Verify with World ID".',
            'Karamihan ng check ay natatapos sa loob ng ilang minuto. Kung kailangan ng review ng tao, aabisuhan ka namin agad kapag tapos na ito — kadalasan sa loob ng ilang oras, at hindi lalampas sa 1 business day.'
         ]
      },
      watchOut: {
         en: 'Your ID is checked by our secure verification partner and is never stored by Moodeng. If it gets stuck, retry in Chrome or Safari — not a browser inside Facebook or Messenger — with a clear, well-lit photo.',
         fil: 'Ang ID mo ay chine-check ng secure na partner namin at hindi kailanman sine-save ng Moodeng. Kung na-stuck, subukan ulit sa Chrome o Safari — hindi sa browser na nasa loob ng Facebook o Messenger — gamit ang malinaw at maliwanag na photo.'
      },
      guide: {
         path: '/learn/verification-and-why-its-required',
         label: { en: 'Verification & Security', fil: 'Verification at seguridad' }
      },
      keywords: ['id', 'selfie', 'kyc', 'identity', 'world id']
   },
   {
      id: 'still-not-verified',
      category: 'verify',
      emoji: '⏳',
      title: { en: "I signed up but I'm not verified", fil: 'Naka-sign up na pero hindi pa verified' },
      subtitle: { en: 'Sign-up and verify are separate', fil: 'Magkaiba ang sign-up at verify' },
      question: {
         en: "I signed up but I'm still not verified — what do I do?",
         fil: 'Naka-sign up na ako pero hindi pa verified — ano ang gagawin ko?'
      },
      steps: {
         en: [
            'In the app, tap "Verify Yourself".',
            'Choose "Verify Your ID" — the quick national ID photo + selfie check, about 3 minutes.',
            'Already a World App user? Choose "Verify with World ID" instead.',
            'If it is stuck, retry in a real browser (Chrome or Safari) and make sure the photo is clear and well lit.'
         ],
         fil: [
            'Sa app, i-tap ang "I-verify ang sarili mo".',
            'Piliin ang "I-verify ang ID mo" — mabilis na national ID photo + selfie, mga 3 minuto.',
            'Gumagamit ka na ng World App? Piliin ang "Verify with World ID".',
            'Kung na-stuck, subukan ulit sa totoong browser (Chrome o Safari) at siguraduhing malinaw at maliwanag ang photo.'
         ]
      },
      watchOut: {
         en: 'Signing up alone is not enough — verifying is the last step before you can send a request.',
         fil: 'Hindi sapat ang pag-sign up lang — ang pag-verify ang huling hakbang bago ka makapagpadala ng request.'
      },
      guide: {
         path: '/learn/verification-and-why-its-required',
         label: { en: 'Verification & Security', fil: 'Verification at seguridad' }
      },
      keywords: ['pending', 'stuck', 'not working', 'unverified']
   },

   // ─── Wallet & Base Account ────────────────────────────────────────────────
   {
      id: 'instant-wallet',
      category: 'wallet',
      emoji: '⚡',
      title: { en: 'The Instant Wallet', fil: 'Ang Instant Wallet' },
      subtitle: { en: 'Your default wallet — no app, no seed phrase', fil: 'Default wallet mo — walang app, walang seed phrase' },
      question: { en: 'What is the Instant Wallet and is it safe?', fil: 'Ano ang Instant Wallet at ligtas ba ito?' },
      intro: {
         en: "The Instant Wallet is Moodeng's default wallet for borrowers: a real, self-custodial wallet set up for you straight from your Moodeng login — no app to download and no seed phrase to write down. Borrowers receive USDC loans in it. (Moo-lenders: we recommend a Base Account, but you can use an Instant Wallet too.) It earns Pandesal points exactly like any other wallet, it works even when Base Account sign-in is blocked (like the PLDT / Smart block), and it is gasless — Moodeng covers the network fees, so you don't need ETH to repay or cash out. Prefer a Base Account? You can connect one instead.",
         fil: 'Ang Instant Wallet ang default wallet ng mga borrower sa Moodeng: totoo at self-custodial na wallet na ise-set up para sa iyo diretso mula sa Moodeng login mo — walang app na ida-download at walang seed phrase na isusulat. Dito tinatanggap ng mga borrower ang USDC loan nila. (Para sa mga moo-lender, Base Account ang inirerekomenda namin, pero puwede rin ang Instant Wallet.) Kumikita ito ng Pandesal points gaya ng kahit anong wallet, gumagana kahit naka-block ang Base Account sign-in (gaya ng block sa PLDT / Smart), at gasless — sagot ng Moodeng ang network fee, kaya hindi mo kailangan ng ETH para magbayad o mag-cash out. Mas gusto mo ng Base Account? Puwede mo iyon ikonekta.'
      },
      watchOut: {
         en: 'You fully own it. You can export its private key anytime from Account → Account Settings → Wallet → "Export wallet key" and import it into MetaMask, Trust, or any wallet — then you\'re free to leave Moodeng entirely.',
         fil: 'Ikaw ang ganap na may-ari. Puwede mong i-export ang private key anumang oras sa Account → Mga setting ng account → Wallet → "I-export ang wallet key" at i-import sa MetaMask, Trust, o kahit anong wallet — at malaya ka nang umalis sa Moodeng nang tuluyan.'
      },
      keywords: ['instant wallet', 'create my wallet', 'no seed', 'export key', 'embedded wallet']
   },
   {
      id: 'coinbase-vs-base',
      category: 'wallet',
      emoji: '🟣',
      title: { en: 'Coinbase app vs Base Account', fil: 'Coinbase app vs Base Account' },
      subtitle: {
         en: 'No Coinbase app needed — Base Account is optional',
         fil: 'Hindi kailangan ang Coinbase app — opsyonal ang Base Account'
      },
      question: { en: 'Do I need the Coinbase app or a Base Account?', fil: 'Kailangan ko ba ang Coinbase app o Base Account?' },
      steps: {
         en: [
            "You don't need either to get started — Moodeng sets up your Instant Wallet from your login. If you'd rather use a Base Account, create it at account.base.app.",
            'You do not need the Coinbase app. Base is a network built by Coinbase, but the app is a different thing.',
            'A Base Account is passwordless and seedless — you sign in with email or a passkey.'
         ],
         fil: [
            'Hindi mo kailangan ang alinman para magsimula — ise-set up ng Moodeng ang Instant Wallet mo mula sa login mo. Kung mas gusto mo ng Base Account, gumawa nito sa account.base.app.',
            'Hindi mo kailangan ang Coinbase app. Ang Base ay network na ginawa ng Coinbase, pero ibang bagay ang app.',
            'Ang Base Account ay walang password at walang seed phrase — email o passkey ang gamit sa pag-sign in.'
         ]
      },
      watchOut: {
         en: 'Because it is seedless, there is no 12-word recovery phrase to lose — and Moodeng will never ask you for a seed or recovery phrase. Nobody legitimate ever will.',
         fil: 'Dahil seedless, walang 12-word recovery phrase na mawawala — at hindi kailanman hihingin ng Moodeng ang seed o recovery phrase mo. Walang lehitimong tao ang hihingi nito.'
      },
      guide: { path: '/learn/using-usdc-on-moodeng-credit', label: { en: 'Using USDC on Moodeng', fil: 'Paggamit ng USDC sa Moodeng' } },
      keywords: ['coinbase', 'base', 'which app', 'account.base.app']
   },
   {
      id: 'create-base-account',
      category: 'wallet',
      emoji: '🆕',
      title: { en: "Can't create a Base Account", fil: 'Hindi makagawa ng Base Account' },
      subtitle: { en: "Fix a page that won't load", fil: 'Solusyon kapag ayaw mag-load ang page' },
      question: {
         en: "The Base Account page won't load — how do I create one?",
         fil: 'Ayaw mag-load ng Base Account page — paano ako gagawa?'
      },
      steps: {
         en: [
            'Switch from Wi-Fi to mobile data (or the other way around). Some Wi-Fi networks block the sign-in — this fixes it surprisingly often.',
            'Use a real browser — Chrome or Safari — not a browser inside another app.',
            'Try again at account.base.app.',
            'If it still fails, your network may be blocking Base — see "Base won\'t load (PLDT / Smart)".'
         ],
         fil: [
            'Lumipat mula Wi-Fi papuntang mobile data (o kabaligtaran). May mga Wi-Fi na hina-block ang sign-in — madalas, naaayos nito ang problema.',
            'Gumamit ng totoong browser — Chrome o Safari — hindi sa browser na nasa loob ng ibang app.',
            'Subukan ulit sa account.base.app.',
            'Kung ayaw pa rin, baka hina-block ng network mo ang Base — tingnan ang "Ayaw mag-load ng Base (PLDT / Smart)".'
         ]
      },
      keywords: ['base account', 'wont load', 'cant create', 'sign up base']
   },
   {
      id: 'base-wont-load-ph',
      category: 'wallet',
      emoji: '📶',
      title: { en: "Base won't load (PLDT / Smart)", fil: 'Ayaw mag-load ng Base (PLDT / Smart)' },
      subtitle: { en: 'Network blocking — three fixes', fil: 'Bina-block ng network — tatlong solusyon' },
      question: {
         en: "Base won't load on my network and my wallet won't connect — what do I do?",
         fil: 'Ayaw mag-load ng Base sa network ko at ayaw kumonekta ng wallet — ano ang gagawin ko?'
      },
      intro: {
         en: 'Some Philippine networks (notably PLDT and Smart) block the sign-in service Base uses. When that happens, account.base.app won\'t load or connecting your wallet dead-ends — sometimes with a "your connection is not private" or security warning — even though the rest of the internet works. This is the network, not your phone or account.',
         fil: 'May mga Philippine network (lalo na PLDT at Smart) na hina-block ang sign-in service ng Base. Kapag ganito, ayaw mag-load ng account.base.app o hindi natutuloy ang pag-connect ng wallet — minsan may "your connection is not private" o security warning — kahit gumagana ang iba pang internet. Sa network ang problema, hindi sa phone o account mo.'
      },
      steps: {
         en: [
            'Easiest — use your Instant Wallet instead. Tap "Create Instant Wallet" on the wallet screen. No app, no seed phrase, and network fees are covered for you.',
            'Switch Wi-Fi ↔ mobile data. If one network blocks it, the other often works.',
            'Install the free "1.1.1.1" app by Cloudflare, turn it On, then reopen account.base.app.',
            'Or use a reputable free VPN like Proton VPN — turn it on before opening the sign-in page, connect to a nearby location, then reopen Moodeng.'
         ],
         fil: [
            'Pinakamadali — Instant Wallet na lang ang gamitin. I-tap ang "Gumawa ng Instant Wallet" sa wallet screen. Walang app, walang seed phrase, at sagot na ang network fee mo.',
            'Lumipat ng Wi-Fi ↔ mobile data. Kung naka-block ang isa, madalas gumagana ang kabila.',
            'I-install ang libreng "1.1.1.1" app ng Cloudflare, i-On ito, tapos buksan ulit ang account.base.app.',
            'O gumamit ng maaasahang libreng VPN gaya ng Proton VPN — i-on bago buksan ang sign-in page, kumonekta sa malapit na lokasyon, tapos buksan ulit ang Moodeng.'
         ]
      },
      watchOut: {
         en: 'A VPN only changes how your connection is routed — it never touches your funds. Use only a well-known VPN or the official 1.1.1.1 app, and remember Moodeng will never ask for your seed or recovery phrase.',
         fil: 'Ang VPN ay nagbabago lang kung paano dumadaan ang koneksyon mo — hindi nito hinahawakan ang pera mo. Gumamit lang ng kilalang VPN o ang opisyal na 1.1.1.1 app, at tandaan na hindi hihingin ng Moodeng ang seed o recovery phrase mo.'
      },
      keywords: ['pldt', 'smart', 'vpn', '1.1.1.1', 'cloudflare', 'proton', 'blocked', 'connection not private']
   },
   {
      id: 'in-app-browser',
      category: 'wallet',
      emoji: '🌐',
      title: { en: 'Open in a real browser', fil: 'Buksan sa totoong browser' },
      subtitle: { en: 'Fix sign-in inside Facebook / Messenger', fil: 'Ayusin ang sign-in sa loob ng Facebook / Messenger' },
      question: {
         en: "Sign-in / my wallet won't work when I opened Moodeng from Facebook — what do I do?",
         fil: 'Ayaw gumana ng sign-in / wallet nang binuksan ang Moodeng mula sa Facebook — ano ang gagawin ko?'
      },
      intro: {
         en: "If you opened Moodeng by tapping a link inside Facebook, Messenger, Instagram, or LINE, you're in that app's built-in mini-browser. Sign-in and wallet pop-ups often fail silently there — nothing happens, or you see a 403 error.",
         fil: 'Kung binuksan mo ang Moodeng sa pamamagitan ng link sa loob ng Facebook, Messenger, Instagram, o LINE, nasa built-in na mini-browser ka ng app na iyon. Doon, madalas pumapalya ang sign-in at wallet pop-up nang walang lumalabas na error — walang nangyayari, o may 403 error.'
      },
      steps: {
         en: [
            'Tap the three dots (⋯) in the corner and choose "Open in Chrome" / "Open in Safari" / "Open in external browser".',
            'Or copy the link and paste it into Chrome or Safari directly.',
            'Then sign in and connect your wallet again from there.'
         ],
         fil: [
            'I-tap ang tatlong tuldok (⋯) sa sulok at piliin ang "Open in Chrome" / "Open in Safari" / "Open in external browser".',
            'O kopyahin ang link at i-paste nang diretso sa Chrome o Safari.',
            'Tapos mag-sign in at ikonekta ulit ang wallet mo mula roon.'
         ]
      },
      keywords: ['in-app browser', 'facebook browser', 'messenger', '403', 'open in chrome']
   },
   {
      id: 'wallet-wont-connect',
      category: 'wallet',
      emoji: '🔌',
      title: { en: "Wallet won't connect", fil: 'Ayaw kumonekta ng wallet' },
      subtitle: { en: 'The reset that works', fil: 'Ang reset na gumagana' },
      question: {
         en: "My wallet won't connect to Moodeng — what do I do?",
         fil: 'Ayaw kumonekta ng wallet ko sa Moodeng — ano ang gagawin ko?'
      },
      steps: {
         en: [
            'Close every tab where Moodeng is open.',
            'Open your wallet app and disconnect Moodeng if it shows as connected.',
            'Close the browser completely, then reopen it.',
            'Open Moodeng again in Chrome or Safari — not a browser inside another app.',
            'Tap Connect Wallet again and approve the request when it appears.'
         ],
         fil: [
            'Isara lahat ng tab kung saan bukas ang Moodeng.',
            'Buksan ang wallet app mo at i-disconnect ang Moodeng kung nakakonekta ito.',
            'Isara nang buo ang browser, tapos buksan ulit.',
            'Buksan ulit ang Moodeng sa Chrome o Safari — hindi sa browser na nasa loob ng ibang app.',
            'I-tap ulit ang "Ikonekta ang wallet" at aprubahan ang request kapag lumabas ito.'
         ]
      },
      watchOut: {
         en: 'On PLDT and Smart the sign-in is sometimes blocked by the network itself. If the page won\'t load or shows a security warning, use your Instant Wallet or see "Base won\'t load (PLDT / Smart)".',
         fil: 'Sa PLDT at Smart, minsan hina-block mismo ng network ang sign-in. Kung ayaw mag-load o may security warning, gamitin ang Instant Wallet mo o tingnan ang "Ayaw mag-load ng Base (PLDT / Smart)".'
      },
      keywords: ['connect wallet', 'reset', 'disconnect', 'approve']
   },
   {
      id: 'try-again-twice',
      category: 'wallet',
      emoji: '🔁',
      title: { en: '"Try again" keeps popping up', fil: 'Paulit-ulit ang "Try again"' },
      subtitle: { en: 'When you have to tap twice', fil: 'Kapag kailangang i-tap nang dalawang beses' },
      question: {
         en: '"Try again" keeps popping up / I have to tap twice — how do I fix it?',
         fil: 'Paulit-ulit ang "Try again" / kailangang i-tap nang dalawang beses — paano ayusin?'
      },
      steps: {
         en: [
            "Tap the connect / approve button directly — don't wait for it to happen automatically.",
            'Approve the pop-up when it appears.',
            'If nothing appears, redo the "Wallet won\'t connect" reset.'
         ],
         fil: [
            'I-tap nang diretso ang connect / approve button — huwag hintaying mangyari ito nang kusa.',
            'Aprubahan ang pop-up kapag lumabas.',
            'Kung walang lumalabas, ulitin ang reset sa "Ayaw kumonekta ng wallet".'
         ]
      },
      keywords: ['try again', 'tap twice', 'popup', 'returning user']
   },

   // ─── Adding & repaying USDC ───────────────────────────────────────────────
   {
      id: 'repay',
      category: 'money-in',
      emoji: '💸',
      title: { en: 'How to repay your loan', fil: 'Paano bayaran ang loan' },
      subtitle: { en: 'Send USDC on Base to the Repay address', fil: 'Magpadala ng USDC sa Base papunta sa repayment address' },
      question: { en: 'How do I repay my loan?', fil: 'Paano bayaran ang loan ko?' },
      steps: {
         en: [
            'Open the Repay screen — it shows the exact amount and lets you copy the repayment address.',
            "If you don't hold USDC yet, buy some on Binance P2P, PDAX, or GCrypto (GCash).",
            'Send the USDC to the repayment address, and choose Base as the network.',
            'You can pay in parts — the Repay screen has 25% / 50% / 75% / Full buttons, or a custom amount.'
         ],
         fil: [
            'Buksan ang Magbayad screen — ipinapakita nito ang eksaktong halaga at doon mo makokopya ang repayment address.',
            'Kung wala ka pang USDC, bumili sa Binance P2P, PDAX, o GCrypto (GCash).',
            'Ipadala ang USDC sa repayment address, at piliin ang Base bilang network.',
            'Puwede kang magbayad nang paunti-unti — may mga button na 25% / 50% / 75% / Buong halaga ang Magbayad screen, o puwede kang maglagay ng sariling halaga.'
         ]
      },
      watchOut: {
         en: 'Always select Base as the network — the wrong network can lose the funds. Repaying before the due date earns Pandesal points, and after a full-limit loan repaid on time, your limit will probably go up.',
         fil: 'Laging piliin ang Base bilang network — puwedeng mawala ang pera kapag mali ang network. Nagdadagdag ng Pandesal points ang pagbabayad bago ang due date, at kapag nabayaran mo nang on time ang full-limit na loan, malamang tataas ang limit mo.'
      },
      guide: { path: '/learn/repaying-your-loan', label: { en: 'Ways to repay your loan', fil: 'Mga paraan ng pagbabayad ng loan mo' } },
      keywords: ['repay', 'pay back', 'due', 'binance', 'coins.ph', 'pdax']
   },
   {
      id: 'add-funds',
      category: 'money-in',
      emoji: '➕',
      title: { en: 'Add USDC to your wallet', fil: 'Magdagdag ng USDC sa wallet' },
      subtitle: { en: 'Buy on an exchange, send on Base', fil: 'Bumili sa exchange, ipadala sa Base' },
      question: { en: 'How do I add USDC to my wallet?', fil: 'Paano magdagdag ng USDC sa wallet ko?' },
      steps: {
         en: [
            'Buy USDC on an exchange you use — Binance P2P, PDAX, or GCrypto (GCash).',
            'Withdraw / send it to your Moodeng wallet address.',
            'Always select USDC and the Base network when sending.'
         ],
         fil: [
            'Bumili ng USDC sa exchange na ginagamit mo — Binance P2P, PDAX, o GCrypto (GCash).',
            'I-withdraw / ipadala ito sa Moodeng wallet address mo.',
            'Laging piliin ang USDC at ang Base network kapag nagpapadala.'
         ]
      },
      watchOut: {
         en: 'Sending on the wrong network can result in lost funds — always choose Base.',
         fil: 'Puwedeng mawala ang pera kapag mali ang network na ginamit sa pagpapadala — laging piliin ang Base.'
      },
      guide: { path: '/learn/adding-funds-to-your-wallet', label: { en: 'Ways to add USDC', fil: 'Mga paraan para magdagdag ng USDC' } },
      keywords: ['add funds', 'buy usdc', 'deposit', 'top up', 'on-ramp']
   },
   {
      id: 'paying-in-parts',
      category: 'money-in',
      emoji: '🧩',
      title: { en: 'Paying in parts', fil: 'Pagbabayad nang paunti-unti' },
      subtitle: { en: 'Some now, some later', fil: 'Kaunti ngayon, kaunti sa susunod' },
      question: { en: 'Can I pay my loan in parts?', fil: 'Puwede bang hulugan ang loan?' },
      intro: {
         en: 'Yes. The Repay screen has 25% / 50% / 75% / Full buttons or a custom amount, and the loan stays active until it is fully paid. Partial on-time payments still earn Pandesal points — about 7 points for 75% paid, 5 for 50%, 3 for 25% — while a full on-time payment earns the most (10). If part of the payment lands after the due date, that late part earns 0 points, but the amount you owe never grows: no late fees, no rollover. Paying as much as you can before the due date is always better than nothing.',
         fil: "Oo. May mga button na 25% / 50% / 75% / Buong halaga ang Magbayad screen, o puwede kang maglagay ng sariling halaga, at aktibo pa rin ang loan hangga't hindi pa buo ang bayad. May Pandesal points pa rin ang bahaging bayad na on time — mga 7 puntos sa 75%, 5 sa 50%, 3 sa 25% — habang pinakamarami ang makukuha sa buong bayad na on time (10). Kung may bahagi ng bayad na pumasok pagkalipas ng due date, 0 puntos ang bahaging iyon, pero hindi lumalaki ang utang mo: walang late fee, walang rollover. Mas mabuti nang magbayad ng kaya mo bago ang due date kaysa wala."
      },
      keywords: ['partial', 'installment', 'hulugan', 'part payment']
   },
   {
      id: 'multiple-loans',
      category: 'money-in',
      emoji: '🔢',
      title: { en: 'More than one loan at a time', fil: 'Higit sa isang loan nang sabay' },
      subtitle: { en: 'Yes, within your available limit', fil: "Oo, hangga't kasya sa limit" },
      question: { en: 'Can I have more than one loan at a time?', fil: 'Puwede bang higit sa isang loan nang sabay?' },
      intro: {
         en: "Yes — you can have more than one active loan at the same time, as long as the new amount fits within your available credit limit. Your available limit is your current limit minus what you already owe on active loans. If your current loans already use your whole limit, repay some or all before requesting more. Some accounts may also have a cap on how many loans can be active at once — if the app says you've reached your maximum, repay one first.",
         fil: 'Oo — puwede kang magkaroon ng higit sa isang aktibong loan nang sabay, basta kasya ang bagong halaga sa available na limit mo. Ang available na limit ay ang limit mo ngayon bawas ang utang mo sa mga aktibong loan. Kung nagamit na ng mga loan mo ngayon ang buong limit, bayaran muna ang ilan o lahat bago mag-request ulit. May mga account din na may limitasyon kung ilang loan ang puwedeng aktibo nang sabay — kung sinabi ng app na naabot mo na ang maximum, bayaran muna ang isa.'
      },
      keywords: ['two loans', 'multiple', 'second loan', 'at once']
   },

   // ─── Cashing out ──────────────────────────────────────────────────────────
   {
      id: 'cash-out',
      category: 'cash-out',
      emoji: '🏦',
      title: { en: 'Cash out to GCash or a bank', fil: 'Mag-cash out sa GCash o bank' },
      subtitle: { en: 'USDC → pesos, step by step', fil: 'USDC → piso, hakbang-hakbang' },
      question: { en: 'How do I cash out to GCash or my bank?', fil: 'Paano mag-cash out sa GCash o sa bank ko?' },
      steps: {
         en: [
            'Send your USDC to an exchange or service — GCrypto (GCash), PDAX, or Binance P2P.',
            'When sending, always choose Base as the network.',
            'Sell the USDC there, then withdraw pesos to your bank or e-wallet.'
         ],
         fil: [
            'Ipadala ang USDC mo sa exchange o serbisyo — GCrypto (GCash), PDAX, o Binance P2P.',
            'Kapag nagpapadala, laging piliin ang Base bilang network.',
            'Ibenta ang USDC doon, tapos i-withdraw ang piso sa bank o e-wallet mo.'
         ]
      },
      watchOut: {
         en: "Choosing the wrong network can lose the funds — this is the single most important detail. Moodeng charges $0 to cash out; the only cost is the exchange's own fee.",
         fil: 'Puwedeng mawala ang pera kapag mali ang network — ito ang pinakaimportanteng detalye. $0 ang singil ng Moodeng sa cash out; ang tanging bayad ay ang fee ng exchange.'
      },
      guide: {
         path: '/learn/withdrawing-to-your-bank',
         label: { en: 'Withdrawing to a bank account', fil: 'Pag-withdraw sa bank account' }
      },
      keywords: ['cash out', 'withdraw', 'gcash', 'bank', 'off-ramp', 'pesos', 'coins.ph']
   },
   {
      id: 'cash-out-cost',
      category: 'cash-out',
      emoji: '🧮',
      title: { en: 'How much does cashing out cost?', fil: 'Magkano ang cash out?' },
      subtitle: { en: 'Moodeng charges $0; exchanges have a small fee', fil: '$0 sa Moodeng; may maliit na fee ang exchange' },
      question: { en: 'How much does it cost to cash out?', fil: 'Magkano ang gastos sa pag-cash out?' },
      intro: {
         en: "Moodeng itself charges $0. The only cost is the fee or rate of the service you cash out with, and it differs by service. GCrypto (GCash) shows no fee in the cash-out list. Check the amount in that app before you confirm.",
         fil: '$0 ang singil ng Moodeng mismo. Ang tanging gastos ay ang fee o rate ng serbisyong gagamitin mo sa pag-cash out, at iba-iba ito bawat serbisyo. Walang nakikitang fee ang GCrypto (GCash) sa cash-out list. Tingnan ang halaga sa app na iyon bago mo i-confirm.'
      },
      keywords: ['cash out cost', 'fee', 'how much', 'instapay']
   },

   // ─── Credit & Trust Score ─────────────────────────────────────────────────
   {
      id: 'trust-score',
      category: 'credit',
      emoji: '⭐',
      title: { en: 'What are Pandesal points?', fil: 'Ano ang Pandesal points?' },
      subtitle: { en: 'Your repayment reputation', fil: 'Ang reputasyon mo sa pagbabayad' },
      question: { en: 'What are Pandesal points and how are they calculated?', fil: 'Ano ang Pandesal points at paano ito kinakalkula?' },
      intro: {
         en: 'Your Pandesal points reflect how reliably you repay loans. They rise with on-time, in-full repayments and drop with late payments or defaults. Moo-lenders use them to gauge risk when deciding whether to fund your requests. Because they are tied to your wallet, they travel with you — they are not locked inside one app.',
         fil: 'Ipinapakita ng Pandesal points mo kung gaano ka maaasahan sa pagbabayad. Tumataas ito kapag on time at buo ang bayad, at bumababa kapag late ka o nag-default. Ginagamit ito ng mga moo-lender para tantiyahin ang risk kapag nagpapasya sila kung popondohan ka. Dahil nakakabit ito sa wallet mo, kasama mo ito — hindi nakakulong sa iisang app.'
      },
      guide: {
         path: '/learn/understanding-your-trust-score',
         label: { en: 'Understanding your Pandesal points', fil: 'Pag-unawa sa Pandesal points mo' }
      },
      keywords: ['trust score', 'pandesal points', 'pandesal', 'reputation', 'ts']
   },
   {
      id: 'credit-level',
      category: 'credit',
      emoji: '🎚️',
      title: { en: 'What is a Credit Level?', fil: 'Ano ang Credit Level?' },
      subtitle: { en: 'Start small and grow as you repay', fil: 'Simula sa maliit, tumataas habang nagbabayad ka' },
      question: { en: 'What is a Credit Level and how do I move up?', fil: 'Ano ang Credit Level at paano ako aakyat ng level?' },
      intro: {
         en: 'Credit Levels control how much you can borrow at a time. Your first limit is small. It will probably go up when you complete a Credit-Building Loan — a loan at your full current limit, repaid in full and on time. It goes up little by little, and your Dashboard shows your limit and the best days to pay.',
         // NEEDS A NATIVE SPEAKER CHECK (2026-11-30) (the sentences about the limit)
         fil: 'Kinokontrol ng Credit Level kung magkano ang puwede mong hiramin sa isang pagkakataon. Maliit ang una mong limit. Malamang tataas ito kapag natapos mo ang Credit-Building Loan — loan sa buong limit mo ngayon, binayaran nang buo at on time. Paunti-unti itong tumataas, at nasa Dashboard mo ang limit mo at ang pinakamagandang araw para magbayad.'
      },
      guide: { path: '/learn/how-credit-levels-work', label: { en: 'How Credit Levels work', fil: 'Paano gumagana ang Credit Level' } },
      keywords: ['credit level', 'limit', 'level up', 'increase limit']
   },
   {
      id: 'grow-limit',
      category: 'credit',
      emoji: '📈',
      title: { en: 'Grow my credit limit', fil: 'Palakihin ang credit limit' },
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      subtitle: { en: 'Little by little, when you pay on time', fil: 'Paunti-unti, kapag on time ang bayad mo' },
      question: { en: 'How do I increase my credit limit?', fil: 'Paano ko mapapataas ang credit limit ko?' },
      steps: {
         en: [
            'Repay on time. On-time repayment earns Pandesal points, and after a full-limit loan repaid on time, your limit will probably go up.',
            'To move up a level, take a Credit-Building Loan — a loan at your full current limit — and repay it in full and on time.',
            'Your first limit is small. Borrow your full limit, pay on time, and it will probably go up, little by little. Your Dashboard shows it.',
            'A referral code tells us who invited you — entered at the start of the loan application.'
         ],
         fil: [
            // NEEDS A NATIVE SPEAKER CHECK (2026-11-30) (this line and the third)
            'Magbayad on time. Nagdadagdag ng Pandesal points ang on-time na bayad, at kapag nabayaran mo nang on time ang full-limit na loan, malamang tataas ang limit mo.',
            'Para tumaas ng level, kumuha ng Credit-Building Loan — loan sa buong limit mo ngayon — at bayaran nang buo at on time.',
            'Maliit ang una mong limit. Hiramin ang buong limit mo, magbayad on time, at malamang tataas ito, paunti-unti. Nasa Dashboard mo ito.',
            'Sinasabi ng referral code kung sino ang nag-invite sa iyo — inilalagay sa simula ng loan application.'
         ]
      },
      guide: { path: '/learn/how-credit-levels-work', label: { en: 'How Credit Levels work', fil: 'Paano gumagana ang Credit Level' } },
      keywords: ['increase limit', 'grow', 'higher limit', 'level up']
   },
   {
      id: 'credit-vs-trust-loans',
      category: 'credit',
      emoji: '⚖️',
      title: { en: 'Credit-Building vs Trust-Building loans', fil: 'Credit-Building Loan vs Trust-Building Loan' },
      subtitle: { en: 'Which one raises your limit', fil: 'Alin ang nagtataas ng limit' },
      question: {
         en: "What's the difference between Credit-Building and Trust-Building loans?",
         fil: 'Ano ang pagkakaiba ng Credit-Building Loan at Trust-Building Loan?'
      },
      intro: {
         en: 'There are two kinds of loans. A Credit-Building Loan is at your full current limit — repay one on time and your limit will probably go up. A Trust-Building Loan is any smaller loan below your limit; it still grows your repayment record and reputation with moo-lenders, but it does not raise your Credit Level. Most borrowers use both — Trust-Building Loans to keep their repayment record active, Credit-Building Loans to grow the limit.',
         fil: 'May dalawang uri ng loan. Ang Credit-Building Loan ay nasa buong limit mo ngayon — kapag nabayaran mo ito on time, malamang tataas ang limit mo. Ang Trust-Building Loan ay kahit anong loan na mas mababa sa limit mo; pinapalago pa rin nito ang repayment record at reputasyon mo sa mga moo-lender, pero hindi nito itinataas ang Credit Level mo. Karamihan ng borrower ay gumagamit ng dalawa — mga Trust-Building Loan para manatiling aktibo ang repayment record nila, at mga Credit-Building Loan para lumaki ang limit.'
      },
      guide: {
         path: '/learn/trust-building-vs-credit-building-loans',
         label: { en: 'Trust-Building vs Credit-Building', fil: 'Trust-Building vs Credit-Building' }
      },
      keywords: ['credit building', 'trust building', 'full limit', 'difference']
   },
   {
      id: 'repayments-affect-score',
      category: 'credit',
      emoji: '🧾',
      title: { en: 'How repayments affect your points', fil: 'Epekto ng bayad sa Pandesal points' },
      subtitle: { en: 'On-time full = the most points', fil: 'Buong on-time = pinakamaraming puntos' },
      question: { en: 'How do repayments affect my Pandesal points?', fil: 'Paano naaapektuhan ng bayad ang Pandesal points ko?' },
      intro: {
         en: 'Every repayment affects your Pandesal points, and small loans repaid cleanly are worth more than large loans repaid sloppily. On-time, full repayment earns the maximum 10 points. Partial repayments earn proportionally — 75% = 7, 50% = 5, 25% = 3. Any payment after the deadline earns 0 for that transaction. A default leaves a permanent mark on your public profile, visible to all future moo-lenders.',
         fil: 'Bawat bayad ay may epekto sa Pandesal points mo, at mas mahalaga ang maliliit na loan na malinis na binayaran kaysa malalaking loan na palpak ang pagbabayad. Ang on-time at buong bayad ay may pinakamataas na 10 puntos. Proporsyonal naman ang puntos sa bahaging bayad — 75% = 7, 50% = 5, 25% = 3. Ang anumang bayad pagkalipas ng deadline ay 0 puntos para sa transaksyong iyon. Ang default ay nag-iiwan ng permanenteng marka sa public profile mo, nakikita ng lahat ng moo-lender sa hinaharap.'
      },
      guide: {
         path: '/learn/how-repayments-affect-your-trust-score',
         label: { en: 'How repayments affect your points', fil: 'Epekto ng bayad sa Pandesal points' }
      },
      keywords: ['trust points', 'pandesal points', 'scoring', 'on time', 'late', 'default']
   },
   {
      id: 'referral-code',
      category: 'credit',
      emoji: '🎟️',
      title: { en: 'Where do I put a referral code?', fil: 'Saan ilalagay ang referral code?' },
      subtitle: { en: 'Tell us who invited you', fil: 'Sabihin kung sino ang nag-invite sa iyo' },
      question: { en: 'Where do I enter a referral code?', fil: 'Saan ko ilalagay ang referral code?' },
      steps: {
         en: [
            'From the Request Board, tap to apply for a loan.',
            'The first step of the application asks for a referral code — type it and tap "Apply code". (This step only appears for verified borrowers.)',
            'No code? Just tap "Continue to application" — the code is optional and there is no penalty for skipping it.'
         ],
         fil: [
            'Mula sa Request Board, i-tap para mag-apply ng loan.',
            'Sa unang hakbang ng application, hihingin ang referral code — i-type ito at i-tap ang "I-apply ang code". (Lalabas lang ang hakbang na ito para sa mga verified na borrower.)',
            'Walang code? I-tap lang ang "Magpatuloy sa application" — opsyonal ang code at walang penalty kung i-skip mo.'
         ]
      },
      watchOut: {
         en: 'A referral code just tells us who invited you. It does not change your credit limit.',
         fil: 'Sinasabi lang ng referral code kung sino ang nag-invite sa iyo. Hindi nito binabago ang credit limit mo.'
      },
      keywords: ['referral', 'code', 'promo', 'invite', 'bonus']
   },

   // ─── Writing a loan request ───────────────────────────────────────────────
   {
      // The same four steps as the card (REQUEST_COPY in @/lib/requestStatusCopy). FIL: native check
      id: 'where-is-my-request',
      category: 'writing-request',
      emoji: '📍',
      needsRequestCard: true,
      title: { en: 'Where is my request?', fil: 'Nasaan na ang request ko?' },
      subtitle: { en: 'The 4 steps, and whose turn it is', fil: 'Ang 4 na step, at kung sino na ang kikilos' },
      question: { en: 'Where is my loan request now?', fil: 'Nasaan na ang loan request ko?' },
      intro: {
         en: 'Look for "Your request" on the Request Board or your Dashboard. It shows your step.',
         fil: 'Hanapin ang "Ang request mo" sa Request Board o sa Dashboard mo. Makikita roon ang step mo.'
      },
      steps: {
         en: [
            'Papers: "Your turn" means something is missing. Tap the card to see what.',
            'Check: we are looking at your papers or your request.',
            'On the board: moo-lenders can see your request.',
            'Funded: a moo-lender sent you the USDC.'
         ],
         fil: [
            'Papers: "Ikaw na" ang ibig sabihin ay may kulang pa. I-tap ang card para makita.',
            'Check: tinitingnan namin ang papers o request mo.',
            'Sa board: nakikita na ng moo-lenders ang request mo.',
            'Funded: na-send na sa iyo ng moo-lender ang USDC.'
         ]
      },
      watchOut: {
         en: 'See a "Send my request" button? It is not sent yet. Tap it.',
         fil: 'May button na "I-send ang request ko"? Hindi pa ito na-send. I-tap ito.'
      },
      guide: { path: '/request-board', label: { en: 'Open the Request Board', fil: 'Buksan ang Request Board' } },
      keywords: ['status', 'pending', 'processing', 'missing', 'waiting', 'papers', 'documents', 'kulang', 'nasaan']
   },
   {
      id: 'reason-in-english',
      category: 'writing-request',
      emoji: '🌏',
      title: { en: 'It says "write it in English"', fil: 'Nakalagay na "write it in English"' },
      subtitle: { en: 'Why, and how to fix it', fil: 'Bakit, at paano ayusin' },
      question: {
         en: 'The form says to write my loan reason in English — what should I do?',
         fil: 'Sinasabi ng form na isulat sa English ang dahilan ng loan ko — ano ang gagawin ko?'
      },
      intro: {
         en: 'Moo-lenders on Moodeng are in the US and Europe, so a loan reason has to be in English — a request they can\'t read doesn\'t get funded. Tagalog, Taglish, and Bisaya are the usual cause; the form stops there until it\'s rewritten. A borrowed word inside an English sentence is fine ("buying gamot for my mother") — it\'s whole sentences in another language that stop the form. The same applies to "Describe your situation" in the bio step, though the job title itself can stay local ("sari-sari store owner", "jeepney driver").',
         fil: 'Ang mga moo-lender sa Moodeng ay nasa US at Europe, kaya kailangang English ang dahilan ng loan — hindi napopondohan ang request na hindi nila mabasa. Kadalasan, ito ay dahil nakasulat sa Tagalog, Taglish, o Bisaya; hindi tutuloy ang form hangga\'t hindi ito naisusulat muli. Okay lang ang hiram na salita sa loob ng English na pangungusap ("buying gamot for my mother") — ang buong pangungusap sa ibang wika ang nagpapahinto sa form. Pareho rin sa "Ikuwento ang sitwasyon mo" sa bio step, pero puwedeng lokal ang job title ("sari-sari store owner", "jeepney driver").'
      },
      keywords: ['english', 'tagalog', 'language', 'reason', 'translate']
   },
   {
      id: 'reason-too-vague',
      category: 'writing-request',
      emoji: '🔍',
      title: { en: 'My reason is "too vague"', fil: 'Masyadong "vague" ang dahilan ko' },
      subtitle: { en: "It's a nudge, not a block", fil: 'Paalala lang, hindi harang' },
      question: {
         en: "My reason is in English but it still says it's too vague — what do I do?",
         fil: 'English na ang dahilan ko pero sinasabi pa ring masyadong vague — ano ang gagawin ko?'
      },
      intro: {
         en: 'That\'s a different check — the reason names nothing specific ("for personal use", "for my needs"). It\'s a nudge, not a block: the field tells you what to add, and tapping "Make Your Request" a second time posts it anyway. Better to say what the money is actually for and when you get paid — specific reasons get funded more.',
         fil: 'Ibang check iyon — walang tinutukoy na tiyak ang dahilan ("for personal use", "for my needs"). Paalala lang, hindi harang: sinasabi ng field kung ano ang idagdag, at kapag na-tap mo ang "Gumawa ng request" sa pangalawang beses, mapo-post pa rin. Mas mabuting sabihin kung para saan talaga ang pera at kailan ka sasahod — mas madalas mapondohan ang tiyak na dahilan.'
      },
      keywords: ['vague', 'reason', 'specific', 'weak']
   },
   {
      id: 'make-request-does-nothing',
      category: 'writing-request',
      emoji: '🚫',
      title: { en: '"Make Your Request" does nothing', fil: 'Walang nangyayari sa "Gumawa ng request"' },
      subtitle: { en: "You're not verified yet", fil: 'Hindi ka pa verified' },
      question: {
         en: '"Make Your Request" does nothing when I tap it — why?',
         fil: 'Walang nangyayari kapag na-tap ko ang "Gumawa ng request" — bakit?'
      },
      intro: {
         en: "You aren't verified yet. Tapping the greyed button shakes it and highlights a note above it with a Verify Yourself button attached. Verification is the last step before a request can be sent — complete Verify Your ID and the button activates.",
         fil: 'Hindi ka pa verified. Kapag na-tap mo ang naka-grey na button, gagalaw ito at iha-highlight ang paalala sa itaas nito na may button na "I-verify ang sarili mo". Ang verification ang huling hakbang bago makapagpadala ng request — kumpletuhin ang "I-verify ang ID mo" at gagana ang button.'
      },
      guide: {
         path: '/learn/verification-and-why-its-required',
         label: { en: 'Verification & Security', fil: 'Verification at seguridad' }
      },
      keywords: ['make request', 'button', 'grey', 'nothing happens', 'disabled']
   },

   // ─── Safety & your account ────────────────────────────────────────────────
   {
      id: 'defaults',
      category: 'safety',
      emoji: '⚠️',
      title: { en: 'What happens if a loan is unpaid?', fil: 'Ano ang mangyayari kapag hindi nabayaran ang loan?' },
      subtitle: { en: 'Default: a permanent public mark', fil: 'Default: permanenteng public na marka' },
      question: { en: 'What happens if I default on a loan?', fil: 'Ano ang mangyayari kung mag-default ako sa loan?' },
      intro: {
         en: "If a loan isn't repaid it can go into default. A default is a permanent public mark on your record, and your account is frozen from new borrowing until things are resolved — a defaulted or overdue borrower is sent to an account-support screen with a Repay Now option at sign-in. The amount owed still never grows (no late fees, no rollover), and Moodeng never contacts family, friends, or coworkers. If your account is frozen and you think it's a mistake, message the team.",
         fil: 'Kung hindi mabayaran ang loan, puwede itong mapunta sa default. Ang default ay permanenteng public na marka sa record mo, at mafe-freeze ang account mo sa bagong paghiram hangga\'t hindi naaayos — pagka-sign in, dinadala ang borrower na nag-default o overdue na sa account-support screen na may opsyong "Magbayad ngayon". Hindi pa rin lumalaki ang utang (walang late fee, walang rollover), at hindi kailanman kinokontak ng Moodeng ang pamilya, kaibigan, o katrabaho. Kung na-freeze ang account mo at sa tingin mo mali ito, i-message ang team.'
      },
      keywords: ['default', 'unpaid', 'overdue', 'frozen', 'blocked account']
   },
   {
      id: 'safety-reminders',
      category: 'safety',
      emoji: '🛡️',
      title: { en: 'Staying safe on Moodeng', fil: 'Manatiling ligtas sa Moodeng' },
      subtitle: { en: 'The rules that are always true', fil: 'Ang mga tuntuning laging totoo' },
      question: { en: 'How do I stay safe and avoid scams?', fil: 'Paano manatiling ligtas at maiwasan ang scam?' },
      intro: {
         en: 'A few things are always true. Moodeng never holds or moves your money — loans go wallet-to-wallet directly between moo-lender and borrower. Always send USDC on the Base network; the wrong network means lost funds. The Instant Wallet and a Base Account are both seedless, so Moodeng will never ask for a "seed phrase" or "recovery phrase" — and no legitimate helper ever will. When you\'re unsure, it\'s always safe to wait and ask rather than guess, especially before sending funds.',
         fil: 'May ilang bagay na laging totoo. Hindi kailanman hinahawakan o inililipat ng Moodeng ang pera mo — diretsong napupunta ang mga loan mula sa wallet ng moo-lender papunta sa wallet ng borrower. Laging ipadala ang USDC sa Base network; puwedeng mawala ang pera kapag mali ang network. Seedless ang Instant Wallet at ang Base Account, kaya hindi kailanman hihingin ng Moodeng ang "seed phrase" o "recovery phrase" — at walang lehitimong support o helper ang hihingi nito. Kapag hindi ka sigurado, laging ligtas na maghintay at magtanong kaysa manghula, lalo na bago magpadala ng pera.'
      },
      keywords: ['safety', 'scam', 'seed phrase', 'recovery phrase', 'security']
   },
   {
      id: 'account-settings',
      category: 'safety',
      emoji: '⚙️',
      title: { en: 'Manage your account', fil: 'I-manage ang account mo' },
      subtitle: { en: 'Name, email, password, sign out', fil: 'Pangalan, email, password, sign out' },
      question: { en: 'How do I manage my account and security settings?', fil: 'Paano i-manage ang account at security settings ko?' },
      intro: {
         en: "Your account is tied to your wallet, so wallet security is account security. From the Account screen you can update your display name, manage your email, change your password, and sign out. If you use the Instant Wallet, that's also where you export your wallet key (Account → Account Settings → Wallet).",
         fil: 'Nakakabit ang account mo sa wallet mo, kaya ang seguridad ng wallet mo ay seguridad din ng account mo. Mula sa Account screen puwede mong baguhin ang display name, i-manage ang email, palitan ang password, at mag-sign out. Kung Instant Wallet ang gamit mo, doon mo rin ie-export ang wallet key (Account → Mga setting ng account → Wallet).'
      },
      guide: {
         path: '/learn/managing-your-account-and-security-settings',
         label: { en: 'Managing your account', fil: 'Pag-manage ng account' }
      },
      keywords: ['account', 'settings', 'password', 'email', 'display name', 'sign out']
   }
];
