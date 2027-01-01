// Every rule that decides about a borrower, in the team's words, for the rules map (Admin → Pre-screening and Requests).
// The rules themselves run on the server (supabase/functions/_shared, supabase/migrations): this is the list to read.
// `mark` finds the line a rule leaves on a person; a rule without one is matched in rulesMatch.ts, or leaves no mark. Pure.

/** no = the answer is no; hold = no automatic yes, a person decides; score = points off; ask = we ask them; note = the team sees it. */
export type Effect = 'no' | 'hold' | 'score' | 'ask' | 'note';
export type Side = 'new' | 'loan';
export type Switches = Record<string, string>;
export type Rule = {
   id: string;
   group: string;
   name: string;
   /** When it goes off. */
   when: string | ((s: Switches) => string);
   effect: Effect;
   /** What happens then. */
   then: string | ((s: Switches) => string);
   mark?: RegExp;
   /** Off when this says so. No answer from the database = not said. */
   on?: (s: Switches) => boolean;
};
export type RuleGroup = { id: string; side: Side; name: string; about: string };

const json = (raw: string | undefined): Record<string, unknown> => {
   if (!raw?.startsWith('{')) return {};
   try {
      return JSON.parse(raw) as Record<string, unknown>;
   } catch {
      return {};
   }
};
const isOn = (key: string) => (s: Switches) => s[key] === 'on';
const notOff = (key: string) => (s: Switches) => s[key] !== 'off';
const n = (s: Switches, key: string, usual: number) => (Number(s[key]) > 0 ? Number(s[key]) : usual);

export const GROUPS: RuleGroup[] = [
   { id: 'score', side: 'new', name: 'Score', about: 'How the points add up, and when the AI may say yes by itself.' },
   { id: 'video', side: 'new', name: 'Video', about: 'Who is on camera and how they recorded it.' },
   { id: 'answers', side: 'new', name: 'Answers', about: 'What they said and typed.' },
   { id: 'photos', side: 'new', name: 'Job photos', about: 'Photos of their work, and work papers from abroad.' },
   { id: 'proof', side: 'new', name: 'Proof of income', about: 'If the paper can be read, is theirs, and shows a full month.' },
   { id: 'money', side: 'new', name: 'Odd money', about: 'More money than their job explains, and the most likely reason.' },
   { id: 'gambling', side: 'new', name: 'Gambling', about: 'Betting names in their money history and photos.' },
   { id: 'goals', side: 'new', name: 'Five questions', about: 'Three AI judges say if each one is proven.' },
   { id: 'income', side: 'new', name: 'Income questions', about: 'What they typed about income, bills and debts.' },
   { id: 'links', side: 'new', name: 'Linked accounts', about: 'Same person, phone, home or wallet as another account.' },
   { id: 'time', side: 'new', name: 'Waiting and calls', about: 'What happens when they do not answer or do not come.' },
   { id: 'may', side: 'loan', name: 'May they ask', about: 'Checked before any paper.' },
   { id: 'papers', side: 'loan', name: 'Papers we need', about: 'What the loan form wants before it can go out.' },
   { id: 'fit', side: 'loan', name: 'Is the paper good', about: 'If each paper is readable, theirs, recent and whole.' },
   { id: 'inside', side: 'loan', name: 'What the paper shows', about: 'The money, the sums and signs of editing.' },
   { id: 'decline', side: 'loan', name: 'Request turned down', about: 'This request only. The account stays open.' },
   { id: 'limit', side: 'loan', name: 'How much', about: 'What caps the amount.' },
   { id: 'wait', side: 'loan', name: 'Waiting on papers', about: 'Reminders, and when a request is taken down.' }
];

const HELD = 'No automatic yes. A person decides.';
/** Under the automatic yes line only by this: they are asked (supabase/functions/_shared/heldAsk.ts). */
const ASKED =
   'With a good score and only this against them, the AI asks them on Messenger and reads the answer. A clear answer that fits their papers: yes. Still not clear, or it is true: a person decides. No reply at all, asked twice: a person decides.';

export const RULES: Rule[] = [
   // --- New people ---
   {
      id: 'bar',
      group: 'score',
      name: 'Score for an automatic yes',
      when: (s) => `Their score is under ${n(s, 'prescreen_auto_good_at', 70)} of 100.`,
      effect: 'hold',
      then: 'No automatic yes. At or over it, with no warning, the AI says yes by itself.'
   },
   {
      id: 'nobody',
      group: 'score',
      name: 'Nobody there',
      when: 'No face on camera and nothing said.',
      effect: 'score',
      then: 'That answer gets 0.',
      mark: /nobody on camera/
   },
   {
      id: 'disagree',
      group: 'score',
      name: 'The AI’s own reads disagree',
      when: 'It grades the answers more than once and the scores are 4 or more points of 10 apart.',
      effect: 'hold',
      then: `${HELD} The card says which answer.`,
      mark: /reads disagreed on/
   },
   {
      id: 'recorded',
      group: 'video',
      name: 'How they recorded',
      when: 'Dark (4), messy room they did not bother about (4), not serious (4), riding (5), in a vehicle (3), walking (3), bad sound (3), outside (2).',
      effect: 'score',
      then: 'Those points come off, 12 at most. The job video does not count.',
      mark: /for how they recorded/
   },
   {
      id: 'lying',
      group: 'video',
      name: 'Lying down',
      when: 'They are lying down in the video.',
      effect: 'note',
      then: 'The team sees a line: it can be a sign of how serious they are. No points come off and nobody waits for it.',
      mark: /lying down in the video/
   },
   {
      id: 'camera',
      group: 'video',
      name: 'Not really them, live',
      when: 'No face, a photo or a screen instead of a person, someone telling them what to say, or reading a script.',
      effect: 'hold',
      then: HELD,
      mark: /no face on camera|not a live person|someone else is there|reading from a script|nobody on camera in an answer/
   },
   {
      id: 'unheard',
      group: 'video',
      name: 'We could not hear them',
      when: 'The video has no words we can hear, or they typed it instead.',
      effect: 'hold',
      then: `${HELD} Watch the video first.`,
      mark: /could not hear their intro|video is (completely )?silent|no spoken (words|introduction)|unheard|intro transcript/
   },
   {
      id: 'urgent',
      group: 'answers',
      name: 'Urgent, or typing in capitals',
      when: 'They write that it is urgent or an emergency, or type in CAPS.',
      effect: 'score',
      then: '30 points off, 49 at most, and a person decides.',
      mark: /urgency:|urgently need the loan|typed answers in caps/
   },
   {
      id: 'health',
      group: 'answers',
      name: 'Health cost too high',
      when: 'A health cost that goes on, about 30% of their income or more, or a serious long illness.',
      effect: 'hold',
      then: 'A warning only: never a no by itself. No automatic yes, and a person decides. “No more costs” next to “for a cost coming up” does not fit: they are asked which is right first.',
      mark: /medical:|medical (costs|emergency)|costs too high for income|ongoing medical|sick family|loan for a sick/
   },
   {
      id: 'nojob',
      group: 'answers',
      name: 'No job of their own',
      when: 'They say someone else supports them.',
      effect: 'ask',
      then: ASKED,
      mark: /no job of their own|only allowance/
   },
   {
      id: 'job',
      group: 'answers',
      name: 'Job to look at by hand',
      when: 'Sensitive work, or they changed the job 3 times or more in the form.',
      effect: 'hold',
      then: HELD,
      mark: /sensitive work|changed the job/
   },
   {
      id: 'betsay',
      group: 'answers',
      name: 'Betting in their answers',
      when: 'They talk about betting or game money, or money for other people passes through for a site on our betting list.',
      effect: 'hold',
      then: HELD,
      mark: /betting \/ game money/
   },
   {
      id: 'otherloans',
      group: 'answers',
      name: 'Loan to pay other loans',
      when: 'The loan is to pay another lender, or they pay lending apps now.',
      effect: 'ask',
      then: ASKED,
      mark: /repay other loans|other lending apps|gloan|salary loan deductions/
   },
   {
      id: 'nosmall',
      group: 'answers',
      name: 'Does not need a small loan',
      when: 'Big income, or it looks like they are only testing us.',
      effect: 'ask',
      then: ASKED,
      mark: /need a small loan/
   },
   {
      id: 'ourfail',
      group: 'answers',
      name: 'Our own check did not run',
      when: 'Our AI was down when it looked for warnings.',
      effect: 'hold',
      then: 'No automatic yes yet. The check runs again by itself within the hour, up to 3 times. After that a person decides.',
      mark: /red-flag check didn/
   },
   {
      id: 'country',
      group: 'answers',
      name: 'Outside our countries',
      when: 'Their internet is never from the Philippines or Indonesia.',
      effect: 'hold',
      then: HELD,
      mark: /outside the philippines and indonesia/
   },
   {
      id: 'weak',
      group: 'answers',
      name: 'Weak answer',
      when: 'An answer gets 4 of 10 or less.',
      effect: 'hold',
      then: `${HELD} We can ask again.`,
      mark: /weak answer to|is vague|not a back-up plan|job (description|details?) (is|are|not|un)?\W*(vague|thin|verified|unverified)/
   },
   {
      id: 'jobphoto',
      group: 'photos',
      name: 'Job photo problem',
      when: 'Skipped, later than 5 minutes, older than 60 days, a photo of a screen, not live, or not what we asked for.',
      effect: 'hold',
      then: HELD,
      mark: /job photo|job id photo|workspace photo/
   },
   {
      id: 'permit',
      group: 'photos',
      name: 'Work permit abroad',
      when: 'Missing, run out, under 2 months left, or not theirs.',
      effect: 'score',
      then: 'Score is 49 at most, and a person decides.',
      mark: /ofw:/
   },
   {
      id: 'aimade',
      group: 'photos',
      name: 'Made by an AI tool',
      when: 'The job photo looks made by AI, or the paper’s file names the AI tool that made it, like ChatGPT.',
      effect: 'no',
      then: 'The answer is no by itself.',
      mark: /tagged as ai-made|made by an ai tool|ai-generated/,
      on: isOn('prescreen_auto_reject')
   },
   {
      id: 'aistamp',
      group: 'photos',
      name: 'AI stamp, maybe a photo enhancer',
      when: 'The paper’s file has an AI stamp but no tool’s name. Enhancers like Remini leave it.',
      effect: 'hold',
      then: 'No automatic yes or no. A person looks and asks for the original photo.',
      mark: /ai stamp on a paper/
   },
   {
      id: 'noproof',
      group: 'proof',
      name: 'No proof of income',
      when: 'No readable paper. People who apply now cannot send without one.',
      effect: 'hold',
      then: HELD,
      mark: /no (readable )?(proof of income|income (proof|document))|no payslip or salary|job and income un/,
      on: notOff('proof_required')
   },
   {
      id: 'oneunread',
      group: 'proof',
      name: 'One bad photo stops the send',
      when: 'One photo, scan or file in the send cannot be read. A clear photo that is just not a paper stops nothing.',
      effect: 'ask',
      then: 'Nothing in that send counts, and we ask for all of it again.',
      mark: /nothing was counted/,
      on: isOn('unread_photo_blocks')
   },
   {
      id: 'unreadable',
      group: 'proof',
      name: 'Could not be read',
      when: 'The photo or file is not readable.',
      effect: 'hold',
      then: `${HELD} We ask for a better one.`,
      mark: /could not be read|unreadable|not readable|not been read yet/
   },
   {
      id: 'locked',
      group: 'proof',
      name: 'PDF with a password',
      when: 'We cannot open it.',
      effect: 'ask',
      then: 'We ask for the password and remind once. Never an automatic yes while it is closed.',
      mark: /password.protected|pdf with a password/
   },
   {
      id: 'cutoff',
      group: 'proof',
      name: 'Cut off',
      when: 'The side with the amounts is missing.',
      effect: 'ask',
      then: 'The paper is refused and we ask for the PDF file from the app.',
      mark: /cut.off/,
      on: isOn('paper_cut_off')
   },
   {
      id: 'othername',
      group: 'proof',
      name: 'Another name',
      when: 'The name on the paper is not theirs, or there is no name.',
      effect: 'hold',
      then: HELD,
      mark: /another name|different names?|name mismatch|no name (on|visible)|name on (the |payslip|document)|holder name not|account holder name|about_you says/
   },
   {
      id: 'fake',
      group: 'proof',
      name: 'Looks fake or edited',
      when: 'The sums do not add up, or it looks changed or like a template.',
      effect: 'hold',
      then: HELD,
      mark: /looks? (fake|edited|off)|looks? fake or edited|appears edited|fake-looking|falsified|does not add up/
   },
   {
      id: 'part',
      group: 'proof',
      name: 'Only part of the month',
      when: 'Under 25 days, or one half of a payslip month.',
      effect: 'ask',
      then: 'We ask for the rest. No automatic yes until it is there.',
      mark: /part of the month|half-month pay|whole month/
   },
   {
      id: 'mismatch',
      group: 'proof',
      name: 'Income does not match',
      when: 'They say much more than the paper shows, or the paper is for another job.',
      effect: 'hold',
      then: `In the sign-up they can say “That’s not right, let me explain”, and the AI asks on (up to 4 questions on one subject) until it makes sense. If they do not know what to say, they get the same question with answers to tap. Paydays they say themselves are looked up in their own papers; when pay is missing and they gave no days, the AI asks which days. ${HELD}`,
      mark: /income (mismatch|doesn't match)|does(n't| not) (fit|match) (the |their )?(stated )?job|job mismatch|far below|very low activity|document low|no clear pay pattern|(say|said|claim)s? (₱|php)? ?[\d,.]+.*(show|document)|proof of income is weak|no income$/
   },
   {
      id: 'ownslip',
      group: 'proof',
      name: 'Payslip they wrote themselves',
      when: 'The payslip is from their own business.',
      effect: 'hold',
      then: `It counts as no proof. ${HELD}`,
      mark: /their own business/
   },
   {
      id: 'bigmoney',
      group: 'money',
      name: 'More money than fits them',
      when: '₱100,000 a month or more comes in, and it is not a payslip.',
      effect: 'hold',
      then: `${HELD} It does not count as proof of income. With a good score and only this against them, the AI first asks them what the money was.`,
      mark: /^(?!.*(gambl|gaming)).*(money doesn't fit them|money does not fit|mule|passing through|turnover)/
   },
   {
      id: 'reason',
      group: 'money',
      name: 'Most likely reason',
      when: 'The pattern looks like a small shop, cash-in and cash-out, paluwagan, crypto, collecting for someone, family money or loans.',
      effect: 'ask',
      then: 'The team sees the best guess, the lines behind it and one question to ask. Never a yes or no by itself.',
      on: isOn('goal_check')
   },
   {
      id: 'bet',
      group: 'gambling',
      name: 'Betting, ₱1,000 or more',
      when: 'Names on our betting list are in their money history, also one sent on a proof link, and ₱1,000 or more went to them in all.',
      effect: 'no',
      then: 'The answer is no by itself. Somebody who paid us back before is held instead, and a person decides. If a person approved their betting before, they are asked for proof instead (see When they ask for a loan).',
      mark: /gambling in their (statement|history)/,
      on: (s) =>
         !['off', 'observe'].includes(s.income_doc_gambling_reject ?? '') &&
         json(s.request_decline).gambling_ask_first !== true &&
         json(s.request_decline).gambling_unless_agent !== true
   },
   {
      id: 'betagent',
      group: 'gambling',
      name: 'Betting, ₱1,000 or more: no, unless they look like an agent',
      when: 'Names on our betting list are in their money history, also one sent on a proof link, and ₱1,000 or more went to them in all.',
      effect: 'no',
      then: `The answer is no by itself. Somebody who paid us back before is never stopped: their request waits and a person decides. A new person is only held when they look like an agent of a betting site: a lot of money comes in from other people, and nothing comes back from the sites or most of it is from one person. If they say they are an agent, one of these is enough. Also held: we can't read enough to tell. They are asked who it was for. Who says they are an agent then shows their agent page and receipts, and a person decides.`,
      mark: /gambling in their (statement|history)/,
      on: (s) => !['off', 'observe'].includes(s.income_doc_gambling_reject ?? '') && json(s.request_decline).gambling_unless_agent === true
   },
   {
      id: 'betask',
      group: 'gambling',
      name: 'Betting, ₱1,000 or more: asked first',
      when: 'Names on our betting list are in their money history, also one sent on a proof link, and ₱1,000 or more went to them in all.',
      effect: 'hold',
      then: `${HELD} We ask on Messenger, at most twice: was it for them, for other people or both, and what do they add for each ₱50. The team gets one post with their words, how much it was and their pay. A person decides.`,
      mark: /gambling in their (statement|history)/,
      on: (s) =>
         !['off', 'observe'].includes(s.income_doc_gambling_reject ?? '') &&
         json(s.request_decline).gambling_ask_first === true &&
         json(s.request_decline).gambling_unless_agent !== true
   },
   {
      id: 'betsmall',
      group: 'gambling',
      name: 'A little betting',
      when: 'Under ₱1,000 went to betting in all, or the amount could not be read.',
      effect: 'hold',
      then: `The team gets a warning. ${HELD} If they ask for a loan, it waits off the board too.`,
      mark: /(small )?betting in their (statement|history)|small betting|betting, amount not read|only money back from (it|betting)/
   },
   {
      id: 'betai',
      group: 'gambling',
      name: 'The AI thinks it is betting',
      when: 'The name is not on our list, or it is on a photo they left out or sent later.',
      effect: 'hold',
      then: `${HELD} The AI alone never says no.`,
      mark: /may be betting|gambling on|backup reader saw|gambl|gaming/
   },
   {
      id: 'betreceipt',
      group: 'gambling',
      name: 'Betting on a photo from Messenger',
      when: 'They send one receipt or a screenshot on Messenger. It is not proof of income, but it shows betting.',
      effect: 'note',
      then: 'The team gets a post with the photo. Nothing is automatic: it may be another person’s account.'
   },
   {
      id: 'betunnamed',
      group: 'gambling',
      name: 'Payments with no name',
      when: 'Three or more QR payments of the same round amount (₱500 or more) on one day, and the paper does not say who got the money. Payments that came back do not count.',
      effect: 'ask',
      then: 'They are asked who they paid, and the team sees the days and amounts. It is not called betting and never a yes or no by itself. If they answer with a betting site, the team decides.'
   },
   {
      id: 'betsaid',
      group: 'gambling',
      name: 'They name a betting site themselves',
      when: 'We ask about a paper, and their answer names a site on our betting list.',
      effect: 'hold',
      then: 'The team gets a 🎰 line with their words, and the paper is never approved by itself. Never an automatic no.'
   },
   {
      id: 'betblind',
      group: 'gambling',
      name: 'Could not check for betting',
      when: 'A page or photo could not be read.',
      effect: 'hold',
      then: `${HELD} The photo is read again by itself for 7 days, and once it can be read the check runs again.`,
      mark: /gambling check could|checked for gambling|main ai could/
   },
   ...(
      [
         ['who', 'Who they are', 'their name, face and papers are the same person'],
         ['work', 'Their work', 'the job they say is real'],
         ['income', 'Income each month', 'the money comes in, and it is pay'],
         ['spending', 'Where the money goes', 'we can see what they spend on, and it is not betting'],
         ['repay', 'How they pay back', 'there is money left for it when the loan is due']
      ] as const
   ).map(([id, name, what]): Rule => ({
      id: `goal_${id}`,
      group: 'goals',
      name,
      when: `Asks if ${what}. Goes off when it is not proven.`,
      effect: 'hold',
      then: `${HELD} We ask one question about it.`,
      on: isOn('goal_check')
   })),
   ...(
      [
         ['health', 'Family member’s health', 'The loan is for a family member’s health.'],
         ['unsure', 'Not sure how to pay back', 'They say they are not sure how they will pay it back.'],
         ['family', 'Money from family', 'It comes from family or relatives, or is not regular.'],
         ['late', 'Bills or debts late', 'A bill is over 2 months late, or the loan is for a lending app they are late with.'],
         ['costs', 'Nothing left over', 'Rent, bills and debts take all of it.'],
         ['bet', 'Betting too much', 'Over a fifth of their income, or it made them miss a bill.'],
         ['unproven', 'Said much more than shown', 'They typed at least twice what the paper shows.'],
         ['no_read', 'Proof not good enough', 'The proof could not be read, some answers are missing, or there is no 30-day history.'],
         ['tier1', 'Under ₱10,000 a month', 'The stricter check for very low income did not pass.']
      ] as const
   ).map(([id, name, when]): Rule => ({ id: `q_${id}`, group: 'income', name, when, effect: 'hold', then: HELD })),
   {
      id: 'notyet',
      group: 'income',
      name: 'No income of their own yet',
      when: 'A student, nothing coming in now, an allowance, or help now and then.',
      effect: 'no',
      then: 'The answer is “not yet”.',
      mark: /not yet: /
   },
   {
      id: 'same',
      group: 'links',
      name: 'Same person as a turned-down account',
      when: 'Same Facebook, wallet or ID, or same home and name.',
      effect: 'no',
      then: 'The answer is no by itself.',
      mark: /same person as a rejected/,
      on: (s) => !['off', 'observe'].includes(s.linked_auto_reject ?? '')
   },
   {
      id: 'badlink',
      group: 'links',
      name: 'Linked to a bad account',
      when: 'Shares a phone, home or wallet with someone turned down, blocked, or 3 days late or more.',
      effect: 'no',
      then: 'New accounts are blocked for good. A person can undo it.',
      mark: /linked to (a|\d+) bad account/,
      on: (s) => !['off', 'observe'].includes(s.linked_auto_block ?? '')
   },
   {
      id: 'home',
      group: 'links',
      name: 'Same home as another borrower',
      when: 'Same home as someone who has not paid back 2 loans on time yet, or who sent no papers. Often it is one person with two accounts.',
      effect: 'note',
      then: 'The team is told. Nobody waits, second accounts are fine.',
      on: (s) => !['off', 'false'].includes(s.linked_new_hold ?? '')
   },
   {
      id: 'rounds',
      group: 'time',
      name: 'Asked again, still no good answer',
      when: (s) =>
         `We ask up to 4 times. Each time without a good answer takes 10 points off. No at ${n(s, 'prescreen_auto_reject_at', 50)} or lower after 2 tries.`,
      effect: 'no',
      then: 'The answer is no by itself.',
      mark: /auto: (asked|\d+ rounds)|still no good answers/,
      on: isOn('prescreen_auto_reject')
   },
   {
      id: 'nopapers',
      group: 'time',
      name: 'No papers in 7 days',
      when: 'Reminders on day 2 and day 5. Nothing by day 7.',
      effect: 'no',
      then: 'The answer is no by itself.',
      mark: /no papers sent/,
      on: (s) => json(s.signup_no_papers).on === true
   },
   {
      id: 'calls',
      group: 'time',
      name: 'Missed or moved calls',
      when: '2 missed calls, or moved 3 times.',
      effect: 'no',
      then: 'The answer is no by itself.',
      mark: /missed \d+ calls|rescheduled \d+ times/
   },
   // --- Loan requests ---
   {
      id: 'rejected',
      group: 'may',
      name: 'Account turned down or blocked',
      when: 'The account was turned down, blocked or banned.',
      effect: 'no',
      then: 'They cannot ask.'
   },
   {
      id: 'notapproved',
      group: 'may',
      name: 'Not approved yet',
      when: 'Nobody approved the account yet, or the ID check is not done.',
      effect: 'hold',
      then: 'They cannot ask until we decide.'
   },
   {
      id: 'owes',
      group: 'may',
      name: 'Still owes a loan',
      when: 'A loan is out, or late.',
      effect: 'hold',
      then: 'No new loan until it is paid.'
   },
   {
      id: 'call',
      group: 'may',
      name: 'First video call',
      when: 'Their call is not done, they missed it, or they came and we have not said yes or no.',
      effect: 'hold',
      then: 'Lenders do not see the request until we approve them for a loan.'
   },
   ...(
      [
         [
            'papers_history',
            'GCash or bank history',
            '$20 or less: one month (26 of its 30 days or more), in one file or several of the same account. Over $20: two months (56 days or more), several files count together. Not older than 90 days. Last month’s full statement (PDF) is enough when the bank has none for this month yet.'
         ],
         [
            'papers_payslips',
            'Payslips for the month',
            'They have a job or sell. A whole month, or a work certificate with their name and pay on it, from the sign-up or sent later. With only a certificate, their pay must also be seen arriving in their account, or a person looks.'
         ],
         ['papers_bill', 'The bill', 'The loan is for a bill, rent, school or medicine. Not older than 90 days.'],
         ['papers_electric', 'Electric bill', 'Every request.'],
         ['papers_gscore', 'GScore', 'They use lending apps, or we see one in their history.'],
         ['papers_pay_lands', 'Where the pay lands', 'We do not find their pay in the history they sent.']
      ] as const
   ).map(([id, name, when]): Rule => ({
      id,
      group: 'papers',
      name,
      when,
      effect: 'ask',
      then: 'New people get one link for all of it right after the AI score, before any hold. With a low score the questions come first, and the link goes out when no question does. At night in Manila it waits until 8 AM. The form asks for it too. The request waits, and lenders do not see it.',
      on: id === 'papers_electric' ? (s) => isOn('papers_rule')(s) && Boolean(s.electric_bill_always) : isOn('papers_rule')
   })),
   {
      id: 'p_email',
      group: 'papers',
      name: 'Papers sent by email',
      when: 'They email a PDF or photo to support@ from the address on their account, and the email proves it is really from them.',
      effect: 'note',
      then: 'The papers go on their account by themselves, with the same checks. A history or electric bill that reads well counts right away. Other papers wait for a person. If we cannot prove who sent it, nothing is added and the team is told.',
      on: isOn('email_papers')
   },
   {
      id: 'f_short',
      group: 'fit',
      name: 'Too few days, or too old',
      when: 'The history shows under 26 days, half a month of pay, or is old. A statement whose own balances say its last pages are missing counts only up to its last row.',
      effect: 'ask',
      then: 'We ask for the rest.'
   },
   {
      id: 'f_read',
      group: 'fit',
      name: 'Cannot be read, locked or cut off',
      when: 'Not readable, a password, the amounts cut off, or the wrong paper.',
      effect: 'ask',
      then: 'We say what is wrong and ask again.'
   },
   {
      id: 'f_all',
      group: 'fit',
      name: 'One bad photo stops the send',
      when: 'One photo, scan or file in the send cannot be read. A clear photo that is just not a paper stops nothing.',
      effect: 'ask',
      then: 'Nothing in that send counts, and we ask for all of it again. Half a paper is not counted either, and a person looks.',
      on: isOn('unread_photo_blocks')
   },
   {
      id: 'f_name',
      group: 'fit',
      name: 'Name on the paper',
      when: 'Another name, no name, or only a business name.',
      effect: 'hold',
      then: 'The paper waits for a person, or they say whose it is.',
      on: isOn('paper_checks')
   },
   {
      id: 'f_edit',
      group: 'fit',
      name: 'Edited, or used before',
      when: 'Signs of editing, an AI stamp or an AI tool’s name, sums that do not add up, the same file from another account (their own second account does not count, when it is proven theirs and never borrowed), a payment dated after the day they sent it, a test name (“Testing 3”), or an address that is only an example (“123 Business Avenue”).',
      effect: 'hold',
      then: 'The paper waits for a person. The risk check says STOP only with proof: an AI tool’s name in the file, a repeated GCash number, or the same file, rows or ID number from another account. An odd photo size, an editing app or a file saved again is only “look at it”. An AI stamp alone may be a photo enhancer like Remini: the app asks for the original photo, and the risk check says CAREFUL. A name, date or address that can’t be real is red and stops every automatic yes, but nobody is turned down for it.',
      on: isOn('paper_checks')
   },
   {
      id: 'f_garbled',
      group: 'fit',
      name: 'Garbled print, like AI makes',
      when: 'Two reads see the same 4 printed words spelled wrong, or a wrong bank or agency name (MariBank, Pag-IBIG) plus 2 more. Just 3 words, or one wrong name alone: a person looks.',
      effect: 'ask',
      then: 'The paper is refused and we ask them to message us. The next paper goes to a person. At sign-up: no automatic yes.',
      on: isOn('garbled_words')
   },
   {
      id: 'f_sample',
      group: 'fit',
      name: 'The paper says it is not real',
      when: 'Printed on it: an unofficial mockup, made for layout purposes, an AI-generated payslip, or “sample payslip” together with “not an official payroll document” or “do not use as proof of income”. On a photo, two reads must both see it. “Not an official receipt” or “no signature required” is normal and does not count. The same for a photo whose file says it was made with ChatGPT.',
      effect: 'no',
      then: 'Rejected automatically, with the printed words in a team note on their file. Someone approved, or with a funded loan, gets no new loans; the open loan stays. They are told it is closed, not why. Only one soft sign, like “sample payslip” alone: a person looks.',
      on: (s) => s.sample_papers === 'reject'
   },
   {
      id: 'f_sum',
      group: 'fit',
      name: 'Payslip that does not add up',
      when: 'On any payslip in the send, the pay minus the deductions is not the take-home pay, the same in two reads.',
      effect: 'ask',
      then: 'The app shows them both numbers and asks why. No automatic yes: a person reads the answer.'
   },
   {
      id: 'f_ask',
      group: 'fit',
      name: 'Open question or our read failed',
      when: 'Our AI asked something they have not answered, or could not read it.',
      effect: 'hold',
      then: 'It waits for their answer or for a person.'
   },
   {
      id: 'f_rounds',
      group: 'fit',
      name: 'Still open after they answer',
      when: (s) => {
         const rounds = s.ask_rounds === 'off' ? 1 : Math.min(4, n(s, 'ask_rounds', 3));
         return `The AI reads their answers and something is still open, or an answer does not match their payslips (a “one time” loan that two payslips take). Up to ${rounds} rounds for one paper.`;
      },
      effect: 'ask',
      then: 'The app asks the next question, never the same one twice. After the last round a person decides. Not on signs of editing or betting: those go to the team. For an answer that does not match, it asks for a screenshot from the lender, also on a paper approved by itself.'
   },
   {
      id: 'f_request_ask',
      group: 'fit',
      name: 'Open points on a payslip and when they ask for a loan',
      when: 'As soon as a payslip is read: it takes a loan and they said no debts, or money goes to a bank, a lender or something nobody can name. With a loan request also: the pay amount does not match, or the risk check has a question about pay or debts.',
      effect: 'ask',
      then: 'Up to 3 questions in the app, in neutral words, naming every loan and bank on the payslip. The card says the request is not complete yet, and Messenger tells them to go back to the app when they wrote to us in the last 24 hours. The team sees what was asked.',
      on: notOff('request_questions')
   },
   {
      id: 'i_bet',
      group: 'inside',
      name: 'May be betting, or not checked',
      when: 'The AI sees betting that is not on our list, or could not read every page.',
      effect: 'hold',
      then: 'No automatic yes on the paper. A person looks.'
   },
   {
      id: 'i_nopay',
      group: 'inside',
      name: 'No regular pay',
      when: 'No pay in the history, or it does not come regularly.',
      effect: 'score',
      then: '10 points off the paper.'
   },
   {
      id: 'i_low',
      group: 'inside',
      name: 'Too little for this loan',
      when: 'The payment is too big for what comes in, or nothing is left.',
      effect: 'score',
      then: '10 to 35 points off the paper.'
   },
   {
      id: 'i_story',
      group: 'inside',
      name: 'Does not match what they said',
      when: 'The paper tells another story, or the pay they told us does not land.',
      effect: 'note',
      then: 'The team sees it. It does not stop anything.'
   },
   {
      id: 'i_odd',
      group: 'inside',
      name: 'Odd money',
      when: 'One big deposit, many payers, or a pattern that is not pay.',
      effect: 'note',
      then: 'The team sees the most likely reason and one question.'
   },
   {
      id: 'i_noname',
      group: 'inside',
      name: 'Money leaves with no name on it',
      when: 'In a bank history, 60% or more of the money out goes in transfers that name nobody (8 or more, ₱5,000 or more), and no other account of theirs shows those days.',
      effect: 'ask',
      then: 'We ask for the account the money goes to. No automatic yes until it is here. Never a no by itself.'
   },
   {
      id: 'd_bet',
      group: 'decline',
      name: 'Betting, ₱1,000 or more',
      when: '₱1,000 or more went to betting, in a history, a paper, a proof link or their sign-up. Not if a person approved it before.',
      effect: 'no',
      then: 'This request is turned down with kind words. We never say why.',
      on: (s) =>
         json(s.request_decline).mode === 'on' &&
         json(s.request_decline).gambling === true &&
         json(s.request_decline).gambling_ask_first !== true
   },
   {
      id: 'd_betask',
      group: 'decline',
      name: 'Betting, ₱1,000 or more: asked first',
      when: '₱1,000 or more went to betting, in a history, a paper, a proof link or their sign-up. Not if a person approved it before.',
      effect: 'hold',
      then: 'The request waits off the board. We ask on Messenger who the betting was for, once for a person, and a person decides.',
      on: (s) =>
         json(s.request_decline).mode === 'on' &&
         json(s.request_decline).gambling === true &&
         json(s.request_decline).gambling_ask_first === true
   },
   {
      id: 'd_betsmall',
      group: 'decline',
      name: 'A little betting',
      when: 'Under ₱1,000 went to betting in all, or the amount could not be read. Not if a person approved it before 23 December 2026.',
      effect: 'hold',
      then: 'The request waits and the app asks who made the payments. The AI reads the answer. If it makes sense, they get the agreement to sign. If not, a person reads it.',
      on: (s) =>
         json(s.request_decline).mode === 'on' &&
         json(s.request_decline).gambling === true &&
         Number(json(s.request_decline).gambling_pay_percent ?? 0) > 0
   },
   {
      id: 'd_betlimit',
      group: 'decline',
      name: 'The signed betting limit',
      when: 'We accepted what they said about the betting.',
      effect: 'hold',
      then: 'They sign: no more than 5% of their take-home pay a month, from any account they use or share. After that, every loan needs a new history from the same app. Over the limit, that request is turned down.',
      on: (s) => json(s.request_decline).mode === 'on' && Number(json(s.request_decline).gambling_pay_percent ?? 0) > 0
   },
   {
      id: 'd_bethidden',
      group: 'decline',
      name: 'Hidden betting',
      when: 'An older GCash or Maya history shows betting on a day, and a newer one that covers that day does not.',
      effect: 'hold',
      then: 'The request is off the board and the team sees which days. A person compares the two and closes the account for good if it was hidden.',
      on: (s) => json(s.request_decline).mode === 'on' && Number(json(s.request_decline).gambling_pay_percent ?? 0) > 0
   },
   {
      id: 'd_betproof',
      group: 'decline',
      name: 'New betting after we approved it once',
      when: 'A person approved their betting before, and more than ₱500 of new bets show up since then. Bets from before that day do not count.',
      effect: 'hold',
      then: 'The request waits. The app asks them to show that people sent them the money for it, and a person looks at that. ₱500 or less: the same as a little betting.',
      on: (s) => json(s.request_decline).mode === 'on' && Number(json(s.request_decline).gambling_proof_over ?? -1) >= 0
   },
   {
      id: 'd_betpromise',
      group: 'decline',
      name: 'A signed promise about betting',
      when: 'We said yes to that proof.',
      effect: 'hold',
      then: 'They sign with their full name, the same as on their ID, that they do not gamble. The request waits until they sign. If it is not true, their account is closed for good: the team does that by hand.',
      on: (s) => json(s.request_decline).mode === 'on' && Number(json(s.request_decline).gambling_proof_over ?? -1) >= 0
   },
   {
      id: 'd_cash',
      group: 'decline',
      name: 'Cash pay that never lands',
      when: 'They say they are paid in cash, and it never shows in GCash or the bank.',
      effect: 'ask',
      then: 'Their request is not removed. If they told us a bank, GCash or Maya before, the form asks for one screenshot of it showing that pay. Still not there, or they only ever said cash: a person decides.',
      on: isOn('papers_rule')
   },
   {
      id: 'l_cap',
      group: 'limit',
      name: 'Over their cap',
      when: 'They ask for more than the cap the team set.',
      effect: 'hold',
      then: 'Lenders do not see it.'
   },
   {
      id: 'l_income',
      group: 'limit',
      name: 'Income sets the top',
      when: 'Under ₱10,000 a month: no loan. To 14,000: $25. To 20,000: $35. To 25,000: $60. Over: $80. The lower of said and shown counts.',
      effect: 'note',
      then: 'Their limit cannot grow past it.'
   },
   {
      id: 'l_raise',
      group: 'limit',
      name: 'A raise needs proof',
      when: 'Their limit would go up.',
      effect: 'ask',
      then: 'It waits for income, history and a bill.',
      on: isOn('raise_needs_proof')
   },
   {
      id: 'l_oldloan',
      group: 'limit',
      name: 'Old loan paid $1 at a time',
      when: 'They are in the Mahjid program: we closed the loan whose money went to the scammer.',
      effect: 'note',
      then: 'Their limit starts again at $15 (a lower one stays). Each new loan pays back $1 more ($15 → $17.50), until the old loan is paid. Not on a loan paid in 2 parts. They sign a contract in the app first: no signature, no new request.'
   },
   {
      id: 'w_guard',
      group: 'wait',
      name: 'Nothing sent in 24 hours',
      when: (s) => {
         const g = json(s.proof_guard);
         return `We ask, remind after ${g.remind_h ?? 4} and ${g.last_h ?? 20} hours, and nothing came by ${g.remove_h ?? 24}.`;
      },
      effect: 'no',
      then: 'The request is taken down. They can ask again.',
      on: (s) => json(s.proof_guard).on === true
   },
   {
      id: 'w_last',
      group: 'wait',
      name: 'Last check by itself',
      when: 'Someone we approved asked for a loan, and their papers came back and are read.',
      effect: 'note',
      then: 'All in and nothing open: the request goes up by itself, and a person still funds. Betting under ₱1,000: the app asks them about it first. Something only they can answer: the app asks once more. Anything else: the team is told once, with exactly what is open. It never says no.',
      on: isOn('last_check')
   },
   {
      id: 'w_got',
      group: 'wait',
      name: 'Proof link after a send',
      when: 'They sent something on a proof link.',
      effect: 'note',
      then: 'The link shows what we got and says not to send it again. The upload rows do not come back by themselves.'
   },
   {
      id: 'w_needed',
      group: 'wait',
      name: 'One list of what is still needed',
      when: 'A paper is still missing.',
      effect: 'note',
      then: 'One list says what is on file, which days are missing, what waits for one of us (sent or answered on the loan form) and what was asked in the last 24 hours. The link form of the team and the questions of the AI read it.'
   },
   {
      id: 'w_thrice',
      group: 'wait',
      name: 'Asked 3 times in 24 hours',
      when: 'The same paper was asked for 3 times in 24 hours, by the app, the AI or the team.',
      effect: 'hold',
      then: 'The app and the AI do not ask for it again, also not a day later: it stays with a person until they send something new. The team page still says what is missing. One message is one ask, however many questions or files it has. This comes on top of the 2 times the app may ask again on one link.'
   },
   {
      id: 'w_days',
      group: 'wait',
      name: 'Asking for missing days of a history',
      when: 'Part of a two-month history is on file.',
      effect: 'ask',
      then: 'The ask names the account, the days we have and the days still missing, from the same account. For one month too, when the files are of one account we can name. If not, no days are named: we ask for one file with the whole month.'
   },
   {
      id: 'w_same_link',
      group: 'wait',
      name: 'No second link for the same papers',
      when: 'A person of the team asks for something that is already on a link they have not answered.',
      effect: 'hold',
      then: 'No new link is made for it. The form offers to send the same link again, and the database refuses a second one.'
   },
   {
      id: 'w_held_why',
      group: 'wait',
      name: 'A reason to ask again for a paper we hold',
      when: 'The one list says a paper is complete, and a person of the team asks for it again.',
      effect: 'ask',
      then: 'They type why first. The reason is kept with the link, for the team only.'
   },
   {
      id: 'w_pass',
      group: 'wait',
      name: 'Pass from the team',
      when: 'A person said they may go without the rest.',
      effect: 'note',
      then: 'The papers rule is off for one loan, for 7 days.'
   }
];

/** A line an AI or a check wrote that is none of the rules above. */
export const OTHER: Record<Side, Rule> = {
   new: {
      id: 'other',
      group: 'score',
      name: 'Other AI note',
      when: 'The AI wrote a warning in its own words.',
      effect: 'hold',
      then: HELD
   },
   loan: {
      id: 'other_loan',
      group: 'inside',
      name: 'Other note',
      when: 'A check wrote something down that is not one of the rules here.',
      effect: 'note',
      then: 'The team sees it.'
   }
};

const GROUP = new Map(GROUPS.map((g) => [g.id, g]));
export const sideOf = (r: Rule): Side => GROUP.get(r.group)?.side ?? 'new';
export const groupsOf = (side: Side) => GROUPS.filter((g) => g.side === side);
export const rulesOf = (groupId: string) => RULES.filter((r) => r.group === groupId);
export const say = (words: Rule['when'], s: Switches | null) => (typeof words === 'function' ? words(s ?? {}) : words);
/** null = we do not know (the switches could not be read), or it has no switch. */
export const ruleOn = (r: Rule, s: Switches | null): boolean | null => (r.on && s ? r.on(s) : null);
/** Curly quotes, long dashes and capitals differ from writer to writer. */
export const plain = (line: string) => line.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').toLowerCase().trim();
export const ruleForLine = (line: string, side: Side): Rule => {
   const p = plain(line);
   return RULES.find((r) => sideOf(r) === side && r.mark?.test(p)) ?? OTHER[side];
};

export const EFFECT: Record<Effect, { name: string; about: string }> = {
   no: { name: 'Automatic no', about: 'The answer is no without a person.' },
   hold: { name: 'A person decides', about: 'No automatic yes.' },
   score: { name: 'Points off', about: 'The score goes down.' },
   ask: { name: 'We ask them', about: 'They get a question or are asked for a paper.' },
   note: { name: 'Team sees it', about: 'Shown to the team, stops nothing.' }
};
