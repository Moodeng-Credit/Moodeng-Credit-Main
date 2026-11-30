import type { MoneyLabel } from '@/lib/moneyHistory';

// Borrower words for "Money in and out". Few and plain; never the word "wallet" (house rule; tested).
// Filipino: MARKED FOR NATIVE CHECK (written by the team's assistant, not yet read by a Filipino speaker).

export type MoneyLang = 'en' | 'fil';

export interface MoneyCopy {
   tabLoans: string;
   tabMoney: string;
   intro: string;
   moneyIn: string;
   moneyOut: string;
   label: (l: MoneyLabel) => string;
   basescan: string;
   loading: string;
   error: string;
   retry: string;
   empty: string;
   noAccount: string;
   older: string;
   loadingOlder: string;
   timeNote: string;
   notHere: string;
   checking: string;
   found: (amount: string, network: string) => string;
   foundTail: string;
   none: string;
   unknown: string;
   messenger: string;
}

export const MONEY_COPY: Record<MoneyLang, MoneyCopy> = {
   en: {
      tabLoans: 'Loans',
      tabMoney: 'Money in and out',
      intro: 'Every dollar in and out of your Moodeng account.',
      moneyIn: 'Money in',
      moneyOut: 'Money out',
      label: (l) => {
         switch (l.kind) {
            case 'loan':
               return 'Loan from a lender';
            case 'repay':
               return 'Loan payment';
            case 'interest':
               return 'Interest given back';
            case 'deposit':
               return 'Money you added';
            case 'cashout':
               return `Cash-out to ${l.name}`;
            case 'exchange':
               return `Sent to ${l.name}`;
            default:
               return 'Another account';
         }
      },
      basescan: 'View on Basescan',
      loading: 'Loading…',
      error: "Can't load this right now.",
      retry: 'Try again',
      empty: 'No money in or out in the last 90 days.',
      noAccount: 'Your Moodeng account is not set up yet.',
      older: 'Show older',
      loadingOlder: 'Loading…',
      timeNote: 'Times are Manila time.',
      notHere: "I sent money and it's not here",
      checking: 'Checking other networks…',
      found: (amount, network) => `We see ${amount} arrived on ${network}, not Base.`,
      foundTail: "Moodeng only uses Base. Message us and we'll help.",
      none: "We don't see it on other networks either. Check the address you sent to, then message us.",
      unknown: "We couldn't check other networks right now. Message us and we'll help.",
      messenger: 'Message us'
   },
   fil: {
      tabLoans: 'Mga loan',
      tabMoney: 'Pasok at labas ng pera',
      intro: 'Lahat ng perang pumasok at lumabas sa Moodeng account mo.',
      moneyIn: 'Pumasok',
      moneyOut: 'Lumabas',
      label: (l) => {
         switch (l.kind) {
            case 'loan':
               return 'Loan mula sa lender';
            case 'repay':
               return 'Bayad sa loan';
            case 'interest':
               return 'Ibinalik na interes';
            case 'deposit':
               return 'Perang idinagdag mo';
            case 'cashout':
               return `Cash-out sa ${l.name}`;
            case 'exchange':
               return `Ipinadala sa ${l.name}`;
            default:
               return 'Ibang account';
         }
      },
      basescan: 'Tingnan sa Basescan',
      loading: 'Naglo-load…',
      error: 'Hindi ma-load ngayon.',
      retry: 'Subukan ulit',
      empty: 'Walang pumasok o lumabas na pera sa nakaraang 90 araw.',
      noAccount: 'Hindi pa naka-set up ang Moodeng account mo.',
      older: 'Ipakita ang mas luma',
      loadingOlder: 'Naglo-load…',
      timeNote: 'Oras sa Manila.',
      notHere: 'Nagpadala ako ng pera pero wala dito',
      checking: 'Tinitingnan ang ibang network…',
      found: (amount, network) => `Nakita naming dumating ang ${amount} sa ${network}, hindi sa Base.`,
      foundTail: 'Base lang ang gamit ng Moodeng. Mag-message sa amin at tutulungan ka namin.',
      none: 'Wala rin kaming nakita sa ibang network. I-check ang address na pinadalhan mo, tapos mag-message sa amin.',
      unknown: 'Hindi namin ma-check ang ibang network ngayon. Mag-message sa amin at tutulungan ka namin.',
      messenger: 'Mag-message sa amin'
   }
};

export const moneyLang = (locale: string | null | undefined): MoneyLang => (locale === 'fil' ? 'fil' : 'en');
