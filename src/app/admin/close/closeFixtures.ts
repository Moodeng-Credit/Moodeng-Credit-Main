import type { AskAnswer, CloseBoard, ClosePerson } from '../../../../supabase/functions/_shared/closePeople';

// Made-up people for "Who is close to a loan": one for every state a card can be in. Nobody here is real.

/** Sunday 2026-12-27, 2:10 PM where the viewer is. Times are built in the viewer's own time, so "today, 6 PM" holds anywhere. */
const at = (day: number, hour: number, min = 0) => new Date(2026, 11, day, hour, min).toISOString();
export const CLOSE_NOW = new Date(2026, 11, 27, 14, 10).getTime();

const person = (p: Partial<ClosePerson> & Pick<ClosePerson, 'userId' | 'name' | 'lane' | 'leftLine' | 'plan'>): ClosePerson => ({
   first: p.name.split(' ')[0],
   job: null,
   wants: '$15',
   joined: null,
   done: 6,
   total: 7,
   left: [],
   waiting: '',
   news: null,
   follow: null,
   message: null,
   todo: null,
   ...p
});

/** So many hours before the made-up now. */
const ago = (hours: number, min = 0) => new Date(CLOSE_NOW - hours * 3_600_000 - min * 60_000).toISOString();

const NOW: ClosePerson[] = [
   person({
      userId: 'c-maricel',
      name: 'Maricel Santos',
      job: 'Nurse at a clinic',
      lane: 'now',
      done: 7,
      leftLine: 'Everything is here',
      waiting: '5 hours',
      news: 'Sent the payslip',
      plan: { doer: 'you', line: 'All papers are read. Maricel waits for a yes or a no.', at: null },
      todo: { label: 'Say yes or no', to: '/admin/requests?person=c-maricel' }
   }),
   person({
      userId: 'c-jonast',
      name: 'Jonast Ramos',
      joined: ago(26),
      job: 'Cashier',
      lane: 'now',
      left: ['GCash history'],
      leftLine: 'Only the GCash history is left',
      waiting: '4 days',
      plan: { doer: 'them', line: 'We asked Jonast once. No more reminders are coming.', at: null },
      message: {
         text: 'Hi Jonast! Only one thing is left for your $15: your GCash history of the last 30 days. Tap the button and send it, it takes 2 minutes.',
         button: 'Send my GCash history',
         ways: ['Messenger'],
         goesOn: true,
         all: 'yes'
      }
   }),
   person({
      userId: 'c-rhea',
      name: 'Rhea Dizon',
      job: 'Call center agent',
      lane: 'now',
      left: ['Electric bill'],
      leftLine: 'Only the electric bill is left',
      waiting: '1 day',
      plan: { doer: 'ai', line: 'The AI reminds Rhea about the electric bill.', at: at(27, 18) },
      follow: { by: 'Emma', since: at(26, 9), sent: 1, max: 3 }
   }),
   person({
      userId: 'c-liza',
      name: 'Liza Navarro',
      job: 'Customer Service Representative',
      wants: '$10 for school',
      lane: 'now',
      leftLine: 'The bill is in another name',
      waiting: '2 days',
      plan: { doer: 'you', line: 'The bill says another name. A person has to look.', at: null },
      todo: { label: 'Look at the bill', to: '/admin/user/c-liza' }
   }),
   person({
      userId: 'c-dodong',
      name: 'Dodong Abad',
      job: 'Delivery rider',
      lane: 'now',
      done: 5,
      left: ['Payslip', 'GCash history'],
      leftLine: 'The payslip and the GCash history are left',
      waiting: '3 days',
      plan: { doer: 'them', line: 'We asked Dodong twice. No more reminders are coming.', at: null },
      message: {
         text: 'Hi Dodong! Two things are left for your $15: your payslip and your GCash history. Tap the button to send them.',
         button: 'Send my papers',
         ways: ['Messenger', 'email'],
         goesOn: false,
         all: 'card'
      }
   }),
   person({
      userId: 'c-noel',
      name: 'Noel Garcia',
      job: 'Security guard',
      lane: 'now',
      left: ['Payslip'],
      leftLine: 'Only the payslip is left',
      waiting: '6 days',
      plan: { doer: 'them', line: 'Noel has to send the payslip.', at: null }
   })
];

const SOON: ClosePerson[] = [
   // Reminders used up: not "the AI is doing it" any more, one press starts again.
   person({
      userId: 'c-gemma',
      name: 'Gemma Flores',
      job: 'Laundry shop',
      lane: 'soon',
      done: 4,
      left: ['Payslip'],
      leftLine: 'The payslip is left',
      waiting: '8 days',
      plan: { doer: 'them', line: 'We reminded Gemma 3 times. No more reminders are coming.', at: null },
      follow: { by: 'George', since: at(19, 9), sent: 3, max: 3 },
      message: {
         text: 'Hi Gemma! Your payslip is still missing. Tap the button to send it.',
         button: 'Send my payslip',
         ways: ['Messenger'],
         goesOn: true,
         all: 'yes'
      }
   }),
   person({
      userId: 'c-arnel',
      name: 'Arnel Cruz',
      job: 'Tricycle driver',
      wants: 'For school',
      lane: 'soon',
      done: 4,
      left: ['Payslip', 'GCash history', 'Electric bill'],
      leftLine: 'Three papers are left',
      waiting: '1 day',
      plan: { doer: 'ai', line: 'The AI asks Arnel for the payslip.', at: at(28, 9) },
      message: {
         text: 'Hi Arnel! Your payslip is the next thing for your $15. Tap the button to send it.',
         button: 'Send my payslip',
         ways: ['Messenger'],
         goesOn: true
      }
   }),
   person({
      userId: 'c-joy',
      name: 'Joy Bautista',
      job: 'Market stall',
      lane: 'soon',
      done: 4,
      left: ['Video questions'],
      leftLine: 'The video questions are left',
      waiting: '2 days',
      plan: { doer: 'them', line: 'We asked Joy once. No more reminders are coming.', at: null },
      message: {
         text: 'Hi Joy! Your video questions are still open. They take about 5 minutes. Tap the button to start.',
         button: 'Answer the questions',
         ways: ['Messenger'],
         goesOn: true,
         all: 'lately'
      }
   }),
   person({
      userId: 'c-cherry',
      name: 'Cherry Lim',
      lane: 'soon',
      wants: null,
      done: 3,
      left: ['Payslip'],
      leftLine: 'The payslip is left',
      waiting: '3 days',
      plan: { doer: 'ai', line: 'The AI reads the paper Cherry sent.', at: at(27, 20) },
      news: 'Sent the GCash history'
   }),
   person({
      userId: 'c-nestor',
      name: 'Nestor Dela Cruz',
      job: 'Factory worker',
      lane: 'soon',
      done: 4,
      leftLine: 'One payslip cannot be read',
      waiting: '1 day',
      plan: { doer: 'you', line: 'Somebody has to look at the payslip.', at: null },
      todo: { label: 'Look at the payslip', to: '/admin/user/c-nestor' }
   }),
   ...['Aileen Sy', 'Bong Reyes', 'Tess Aquino', 'Ruel Torres', 'Mila Castro', 'Jun Ocampo'].map((name, i) =>
      person({
         userId: `c-soon-${i}`,
         name,
         job: ['Cashier', 'Driver', 'Teacher aide', 'Cook', null, 'Barber'][i],
         lane: 'soon',
         done: 3 + (i % 2),
         left: ['Payslip'],
         leftLine: 'The payslip and the bill are left',
         waiting: `${i + 2} days`,
         plan: { doer: 'ai', line: `The AI reminds ${name.split(' ')[0]} about the payslip.`, at: at(28, 9 + i) }
      })
   )
];

const LATER_NAMES =
   'Ana Ben Carla Dino Elsa Fe Gino Hana Ivy Jake Kris Lito Mara Nino Olive Pia Quin Rico Sol Tina Uly Vic Wena Xian Yna Zaldy Abby Bert Coco Dex Emy Fritz Gab Hazel Ian Jing Kiko Lala Mon Nida Omar Pong Queenie Raf Susan Toto Una Vina Wally Xyra Yoyo Zeny Aldo Bing Cita Dado Ella Fidel Gina Hero'.split(
      ' '
   );
const LATER: ClosePerson[] = LATER_NAMES.map((first, i) =>
   person({
      userId: `c-later-${i}`,
      name: `${first} ${['Reyes', 'Santos', 'Cruz', 'Garcia'][i % 4]}`,
      lane: 'later',
      wants: null,
      done: i % 3,
      leftLine: i % 3 ? 'Stopped at the video questions' : 'Signed up, nothing else yet',
      waiting: `${5 + (i % 9)} days`,
      plan:
         i % 4 === 0
            ? { doer: 'them', line: `${first} went quiet. We have no way to reach them.`, at: null }
            : i === 30
              ? { doer: 'you', line: `${first} asked a question on Messenger. Nobody answered yet.`, at: null }
              : { doer: 'ai', line: `The AI reminds ${first} once more.`, at: at(29, 9) }
   })
);

const NEW: ClosePerson[] = [
   'Grace Uy',
   'Paolo Tan',
   'Lorna Ramos',
   'Marvin Chua',
   'Irene Go',
   'Dennis Yap',
   'Carmi Lopez',
   'Rodel Pineda',
   'Shiela Mae Ong',
   'Efren Luna',
   'Hope Salazar',
   'Tonio Vera',
   'Kaye Mercado'
].map((name, i) =>
   person({
      userId: `c-new-${i}`,
      name,
      job: i < 3 ? ['Cashier', 'Rider', 'Sales clerk'][i] : null,
      wants: null,
      lane: 'new',
      joined: ago(2 + i * 3, 13 * i),
      done: Math.max(1, 4 - Math.floor(i / 3)),
      leftLine: ['Next: the payslip', 'Next: the video questions', 'Next: open Messenger'][Math.min(2, Math.floor(i / 4))],
      plan: { doer: 'ai', line: `The AI reminds ${name.split(' ')[0]} once.`, at: at(28, 9) }
   })
);

/** 6 almost done, 13 new, 11 on the way, 60 who barely started. */
export const CLOSE_BOARD: CloseBoard = {
   readAt: at(27, 12),
   nextAt: at(27, 18),
   newOthers: 4,
   people: [...NOW, ...NEW, ...SOON, ...LATER]
};
export const CLOSE_EMPTY: CloseBoard = { readAt: at(27, 12), nextAt: at(27, 18), newOthers: 0, people: [] };

/** What the made-up AI answers on the dev preview. */
export const fixtureAnswer = (first: string, question: string): AskAnswer =>
   /message|write/i.test(question)
      ? {
           text: `Here is a short message for ${first}. Nothing is sent before you press the button.`,
           draft: `Hi ${first}! You are almost done. One paper is left. Can you send it today?`
        }
      : { text: `${first} sent every paper but one. The last time ${first} opened the app was 2 days ago.`, draft: null };
