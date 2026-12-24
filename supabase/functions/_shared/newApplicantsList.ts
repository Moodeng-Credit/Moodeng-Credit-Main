// What the New applicants page and the Telegram post share: one person as shown, the groups, the count line. No imports,
// so the browser gets only this. The order and the notes are made on the server (newApplicants.ts).

/** good = proven and nothing open, or the team said yes. ask = something to clear up. no = turned down. */
export type Group = 'good' | 'ask' | 'no' | 'started' | 'signed_up';
export type Tone = 'good' | 'warn' | 'bad' | 'plain';
export type Applicant = {
   userId: string;
   screenId: string | null;
   name: string;
   username: string | null;
   group: Group;
   /** 1 = first of the day. Only for people who finished their pre-screening and were not turned down. */
   place: number | null;
   standing: { tone: Tone; text: string };
   /** Their job in their own words, and what they say they earn. */
   job: string | null;
   earns: string | null;
   loanFor: string | null;
   good: string[];
   bad: string[];
   /** What came back when we asked them on Messenger. */
   asked: string | null;
   /** What we asked them through their own page, and what they sent back. Null answer = nothing yet. */
   page?: { asked: string; answer: string | null };
   code: string | null;
   messenger: boolean;
   signedUpAt: string;
   appliedAt: string | null;
   lastAt: string;
};

export const GROUPS: ReadonlyArray<{ id: Group; title: string; about: string }> = [
   { id: 'good', title: 'Look good', about: 'Job and pay are proven and nothing is open, or the team already said yes.' },
   { id: 'ask', title: 'Ask first', about: 'They finished, and something is missing or needs an answer.' },
   { id: 'no', title: 'Turned down', about: 'By our rules or by the team.' },
   { id: 'started', title: 'Started, not finished', about: 'They began the questions and stopped.' },
   { id: 'signed_up', title: 'Only signed up', about: 'An account and nothing else yet.' }
];

/** What the page gets: loan-weekly-digest {"event": "new_applicants", "view": true, "day"}. */
export type ApplicantsPage = { day: string; people: Applicant[]; days: Array<{ day: string; people: number; applied: number }> };

/** "20 new · 4 finished · 2 turned down" */
export const countLine = (list: Applicant[]): string => {
   const n = (g: Group) => list.filter((a) => a.group === g).length;
   const finished = list.filter((a) => a.appliedAt).length;
   return [`${list.length} new`, `${finished} finished`, n('good') && `${n('good')} look good`, n('ask') && `${n('ask')} to ask`, n('no') && `${n('no')} turned down`].filter(Boolean).join(' · ');
};
