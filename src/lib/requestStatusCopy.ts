// The words of the "Your request" card (states: @/lib/requestStatus). Few words, whose move it is, one thing to tap.
// Never: a promise of money or time, a reason for a decision, "we couldn't read it" (the server doesn't tell us why a
// paper waits for a person). Papers are never asked for in chat; "Message us" is for help.
import { readsInTheMorning } from '@/lib/incomeDocSteps';
import { paperText } from '@/lib/papersStep';
import { cardOnlyAsks, type RequestCard, type RequestItem } from '@/lib/requestStatus';

export type RequestLanguage = 'en' | 'fil';
export type RequestAction = 'missing' | 'send' | 'call';
type Words = {
   turn: string;
   title: string;
   line?: string;
   action?: { kind: RequestAction; label: string };
   /** "Message us" under it: only where they may be stuck waiting. */
   help?: boolean;
};

export const REQUEST_COPY = {
   en: {
      name: 'Your request',
      onlyYou: 'Only you see this',
      steps: ['Papers', 'Check', 'On the board', 'Funded'],
      you: 'Your turn',
      us: 'Our turn',
      lenders: 'With moo-lenders',
      help: 'Message us',
      more: (n: number) => `+${n} more`,
      close: 'Close',
      dismiss: 'Hide this request',
      video: 'A short video answer',
      pdfPassword: 'Help us open your PDF',
      question: 'About a paper you sent',
      questionTitle: 'A question for you',
      missingTitle: 'What’s missing',
      missingDone: 'We have everything. Our team is checking it.',
      keepChecking: 'Close, see my request',
      heldTitle: 'We have your request',
      heldLines: ['We’re checking it first.', 'Moo-lenders can’t see it yet.'],
      heldNeedsLines: ['We still need something from you.', 'Moo-lenders can’t see it yet.'],
      sentTitle: 'Request sent',
      sentLines: ['Moo-lenders can see it now.', 'We’ll get back to you.'],
      seeRequest: 'See my request'
   },
   // FIL: native check
   fil: {
      name: 'Ang request mo',
      onlyYou: 'Ikaw lang ang nakakakita',
      steps: ['Papers', 'Check', 'Sa board', 'Funded'],
      you: 'Ikaw na',
      us: 'Kami muna',
      lenders: 'Nasa moo-lenders',
      help: 'I-message kami',
      more: (n: number) => `+${n} pa`,
      close: 'Isara',
      dismiss: 'Itago ang request na ito',
      video: 'Isang maikling video na sagot',
      pdfPassword: 'Tulungan kaming buksan ang PDF mo',
      question: 'Tungkol sa papel na sinend mo',
      questionTitle: 'May tanong kami sa iyo',
      missingTitle: 'Ang kulang',
      missingDone: 'Kumpleto na. Tinitingnan na ito ng team namin.',
      keepChecking: 'Isara, tingnan ang request ko',
      heldTitle: 'Nasa amin na ang request mo',
      heldLines: ['Chine-check muna namin ito.', 'Hindi pa ito nakikita ng moo-lenders.'],
      heldNeedsLines: ['May kailangan pa kami sa iyo.', 'Hindi pa ito nakikita ng moo-lenders.'],
      sentTitle: 'Na-send na ang request',
      sentLines: ['Nakikita na ito ng moo-lenders.', 'Babalikan ka namin.'],
      seeRequest: 'Tingnan ang request ko'
   }
} as const;

/** The progress row for a screen reader. Pure. */
export const requestStepsRead = (now: number, needsYou: boolean, language: RequestLanguage): string => {
   const { steps } = REQUEST_COPY[language];
   const name = steps[now];
   if (now === 3) {
      const done = steps.slice(0, 3).join(', ');
      return language === 'fil' ? `Tapos na: ${done}. Hinihintay: ${name}` : `Done: ${done}. Waiting for: ${name}`;
   }
   return language === 'fil'
      ? `Hakbang ${now + 1} sa 4: ${name}${needsYou ? ', may kailangan sa iyo' : ''}`
      : `Step ${now + 1} of 4: ${name}${needsYou ? ', needs you' : ''}`;
};

/** The name of one missing thing, or of a paper our team checks. Pure. */
export const requestItemName = (item: RequestItem, language: RequestLanguage): string =>
   item.kind === 'video'
      ? REQUEST_COPY[language].video
      : item.kind === 'pdf_password'
        ? REQUEST_COPY[language].pdfPassword
        : item.kind === 'question'
          ? REQUEST_COPY[language].question
          : paperText(item.label, language);

/** Everything the card says in one state. Pure. */
export function requestWords(card: RequestCard, language: RequestLanguage, now = Date.now()): Words {
   const fil = language === 'fil';
   const c = REQUEST_COPY[language];
   const n = card.items.length;
   // FIL: native check (every fil line below)
   switch (card.key) {
      case 'needs_you':
         if (cardOnlyAsks(card))
            return {
               turn: c.you,
               title: fil ? 'Hindi pa kumpleto ang request mo' : 'Your request isn’t complete yet',
               line: fil ? 'Sagutin ang tanong namin para matapos ito.' : 'Answer our question to finish it.',
               action: { kind: 'missing', label: fil ? 'Sagutin' : 'Answer it' }
            };
         return {
            turn: c.you,
            title: fil ? 'Hindi pa kumpleto ang request mo' : 'Your request isn’t complete yet',
            line: fil
               ? `May ${n} bagay pa kaming kailangan sa iyo.`
               : n === 1
                 ? 'We still need 1 thing from you.'
                 : `We still need ${n} things from you.`,
            action: { kind: 'missing', label: fil ? 'Tingnan ang kulang' : 'See what’s missing' }
         };
      case 'checking':
         return {
            turn: c.us,
            title: fil ? 'Chine-check namin ang papers mo' : 'We’re checking your papers',
            line: fil ? 'Puwede mo nang isara ang app.' : 'You can close the app.'
         };
      case 'reading':
         return {
            turn: c.us,
            title: fil ? 'Na-send na. Babasahin namin ang papers mo' : 'Sent. We’ll read your papers',
            // The batches: every 2 hours in the day (paperWaitWords in @/lib/incomeDocSteps).
            line: readsInTheMorning(now)
               ? fil
                  ? 'Binabasa namin sa umaga ang sinend sa gabi. Kapag okay, kusa itong pupunta sa moo-lenders.'
                  : 'We read papers sent at night in the morning. If they’re okay, it goes to moo-lenders by itself.'
               : fil
                 ? 'Mga isa o dalawang oras ito. Kapag okay, kusa itong pupunta sa moo-lenders.'
                 : 'This can take an hour or two. If they’re okay, it goes to moo-lenders by itself.'
         };
      case 'ready':
         return {
            turn: c.you,
            title: fil ? 'Kumpleto na ang papers mo' : 'All your papers are in',
            line: fil ? 'I-send ang request mo para tuloy na ito.' : 'Send your request to keep it moving.',
            action: { kind: 'send', label: fil ? 'I-send ang request ko' : 'Send my request' }
         };
      case 'team':
         if (!n)
            return {
               turn: c.us,
               title: fil ? 'Chine-check ng team namin ang request mo' : 'Our team is checking your request',
               line: fil ? 'Magme-message kami sa iyo.' : 'We’ll message you.',
               help: true
            };
         return {
            turn: c.us,
            title: fil
               ? `Titingnan ng team namin ang ${n} paper${n === 1 ? '' : 's'}`
               : n === 1
                 ? 'Our team will check 1 paper'
                 : `Our team will check ${n} papers`,
            line: card.noResend
               ? fil
                  ? 'Na-send na. Hindi na kailangang i-send ulit.'
                  : `Sent. No need to send ${n === 1 ? 'it' : 'them'} again.`
               : undefined,
            help: true
         };
      case 'amount':
         return {
            turn: c.us,
            title: fil ? 'Chine-check namin ang amount' : 'We’re checking the amount',
            line: fil ? 'Magme-message kami sa iyo.' : 'We’ll message you.',
            help: true
         };
      case 'call':
         return {
            turn: c.you,
            title: fil ? 'Susunod: maikling video call' : 'Next: a short video call',
            line: fil ? 'Pumili ng oras na okay sa iyo.' : 'Pick a time that works for you.',
            action: { kind: 'call', label: fil ? 'Mag-book o palitan ang call' : 'Book or change your call' }
         };
      case 'missed_call':
         return {
            turn: c.you,
            title: fil ? 'Hindi ka namin naabutan sa call' : 'We missed you on the call',
            line: fil ? 'Mag-book ng bagong oras para matuloy.' : 'Book a new time to keep going.',
            action: { kind: 'call', label: fil ? 'Mag-book ng bagong call' : 'Book a new call' }
         };
      case 'on_board':
         return {
            turn: c.lenders,
            title: fil ? 'Nakikita na ng moo-lenders ang request mo' : 'Moo-lenders can see your request',
            line: fil ? 'Sasabihan ka namin kapag may nag-fund.' : 'We’ll tell you if a moo-lender funds it.'
         };
   }
}
