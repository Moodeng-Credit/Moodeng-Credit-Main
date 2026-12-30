/**
 * /recruit "Find partners": one person looks for good affiliates, writes to them from their own inbox and hands the
 * interested ones to the team. From public.my_recruit_board() (migration 20261229150000_find_partners). The server decides
 * who gets in, checks every link and word, and holds the daily cap; this file only reads, words and sends.
 * Nothing here is about borrowers, and nothing here sends a message.
 */
import { type FollowUpContract, parseFollowUpContract } from '@/lib/followUpBoard';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type RecruitPlatform = 'facebook' | 'tiktok' | 'youtube' | 'instagram';
export type RecruitStage =
   | 'checked'
   | 'contacted'
   | 'replied'
   | 'handed_over'
   | 'applied'
   | 'approved'
   | 'not_accepted'
   | 'no_reply'
   | 'stopped';
export type RecruitFollowers = 'unknown' | 'under_1k' | '1k_10k' | '10k_50k' | '50k_up';
export type RecruitTextKind = 'first' | 'follow_up' | 'details';
export type RecruitLang = 'en' | 'fil';

export interface RecruitPerson {
   id: string;
   platform: RecruitPlatform;
   link: string;
   name: string;
   followers: RecruitFollowers;
   why: string;
   stage: RecruitStage;
   ref: string;
   wrote_at: string | null;
   followed_up: boolean;
   next_on: string | null;
}

export interface RecruitText {
   id: number;
   kind: RecruitTextKind;
   lang: RecruitLang;
   label: string;
   body: string;
}

export interface RecruitBoard {
   allowed: boolean;
   /** They are meant to get in, but the team is not done setting it up. */
   waiting: boolean;
   contract_needed: boolean;
   contract: FollowUpContract | null;
   me: string;
   cap: number;
   first_today: number;
   /** YYYY-MM-DD in Manila. */
   today: string;
   stopped_today: RecruitPlatform[];
   texts: RecruitText[];
   people: RecruitPerson[];
}

export const LANG_NAME: Record<RecruitLang, string> = { en: 'English', fil: 'Taglish' };

export const PLATFORM_NAME: Record<RecruitPlatform, string> = {
   facebook: 'Facebook',
   tiktok: 'TikTok',
   youtube: 'YouTube',
   instagram: 'Instagram'
};
export const PLATFORMS = Object.keys(PLATFORM_NAME) as RecruitPlatform[];

export const FOLLOWERS_NAME: Record<RecruitFollowers, string> = {
   unknown: 'Not sure how many followers',
   under_1k: 'Under 1K followers',
   '1k_10k': '1K to 10K followers',
   '10k_50k': '10K to 50K followers',
   '50k_up': 'Over 50K followers'
};
export const FOLLOWERS = Object.keys(FOLLOWERS_NAME) as RecruitFollowers[];

export const STAGE_NAME: Record<RecruitStage, string> = {
   checked: 'To write to',
   contacted: 'Written',
   replied: 'Replied',
   handed_over: 'With the team',
   applied: 'Applied',
   approved: 'Partner',
   not_accepted: 'Not accepted',
   no_reply: 'No answer',
   stopped: 'Stopped'
};
/** The order on the Everyone tab. */
export const STAGES = [
   'replied',
   'checked',
   'contacted',
   'handed_over',
   'applied',
   'approved',
   'no_reply',
   'not_accepted',
   'stopped'
] as const;

/** Words to type into the search of Facebook, TikTok or YouTube by hand. */
export const SEARCH_WORDS = [
   'ipon challenge',
   'budgeting sa sweldo',
   'petsa de peligro',
   'tipid tips',
   'raket',
   'sideline',
   'VA tips',
   'work from home PH',
   'BPO life',
   'financial literacy Pinoy'
] as const;

export const LOOKS = [
   'I looked at their last 20 posts',
   'No betting and no loan apps',
   'They don’t sell “loan approval”',
   'The followers look real'
] as const;

const PROBLEM: Record<string, string> = {
   link: 'Paste the link of their page or profile, not of one post or a “share” link.',
   words: 'We don’t work with betting or loan-app pages.',
   listed: 'This page is already on our list.',
   applied: 'They already applied by themselves.',
   do_not_write: 'We don’t write to this page.',
   name: 'Type the name of their page.',
   reason: 'Say in a few words why they fit.',
   checks: 'Tick all four boxes first.',
   many: 'That is a lot for one day. Add more tomorrow.',
   line: 'Write one personal line first. At least 10 letters.',
   line_words: 'Take out money, promises and “I am Moodeng”. The team talks about pay.',
   cap: 'That’s all for today. Write to more people tomorrow.',
   stopped: 'You got a warning there today. Write there again tomorrow.',
   not_now: 'This changed in the meantime. Refresh the page.',
   gone: 'This changed in the meantime. Refresh the page.'
};
export const recruitProblem = (why: string | null | undefined): string =>
   PROBLEM[why ?? ''] ?? 'Not saved. Check your internet and try again.';

const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isPlatform = (v: unknown): v is RecruitPlatform => typeof v === 'string' && v in PLATFORM_NAME;

export function parseRecruitBoard(raw: unknown): RecruitBoard {
   const o = obj(raw);
   const contract = parseFollowUpContract(o.contract);
   return {
      allowed: o.allowed === true,
      waiting: o.waiting === true,
      contract_needed: o.contract_needed === true,
      contract,
      me: str(o.me),
      cap: Number(o.cap) || 0,
      first_today: Number(o.first_today) || 0,
      today: str(o.today),
      stopped_today: list(o.stopped_today).filter(isPlatform),
      texts: list(o.texts).flatMap((t) => {
         const x = obj(t);
         const kind = str(x.kind);
         return kind === 'first' || kind === 'follow_up' || kind === 'details'
            ? [
                 {
                    id: Number(x.id),
                    kind,
                    lang: str(x.lang) === 'fil' ? ('fil' as const) : ('en' as const),
                    label: str(x.label),
                    body: str(x.body)
                 }
              ]
            : [];
      }),
      people: list(o.people).flatMap((p) => {
         const x = obj(p);
         const stage = str(x.stage);
         if (!isPlatform(x.platform) || !(stage in STAGE_NAME) || !str(x.id)) return [];
         const followers = str(x.followers);
         return [
            {
               id: str(x.id),
               platform: x.platform,
               link: str(x.link),
               name: str(x.name),
               followers: (followers in FOLLOWERS_NAME ? followers : 'unknown') as RecruitFollowers,
               why: str(x.why),
               stage: stage as RecruitStage,
               ref: str(x.ref),
               wrote_at: str(x.wrote_at) || null,
               followed_up: x.followed_up === true,
               next_on: str(x.next_on) || null
            }
         ];
      })
   };
}

export const applyLink = (ref: string): string => `https://moodeng.app/creator?r=${encodeURIComponent(ref)}`;

/** The languages the team has texts in. */
export const recruitLangs = (texts: RecruitText[]): RecruitLang[] =>
   (Object.keys(LANG_NAME) as RecruitLang[]).filter((l) => texts.some((t) => t.lang === l));

/** The text of this kind in their language, else in the other one: never nothing while there is a text. */
export const recruitTextFor = (texts: RecruitText[], kind: RecruitTextKind, lang: RecruitLang): RecruitText | undefined =>
   texts.find((t) => t.kind === kind && t.lang === lang) ?? texts.find((t) => t.kind === kind);

/** The text with everything filled in, the way it is sent. */
export function fillRecruitText(body: string, person: Pick<RecruitPerson, 'name' | 'ref'>, me: string, line = ''): string {
   const words: Record<string, string> = { name: person.name, me, line: line.trim().replace(/\s+/g, ' '), form: applyLink(person.ref) };
   return body.replace(/\{\{(name|me|line|form)\}\}/g, (_, key: string) => words[key]);
}

/** The same rule as the server: no money, no promise, never as if they were Moodeng. */
export function lineProblem(line: string): string | null {
   const v = line.trim().replace(/\s+/g, ' ');
   if (v.length < 10) return PROBLEM.line;
   if (v.length > 300) return 'Make it shorter.';
   if (
      /[$₱€]|\b(php|usd|usdc|pesos?|dollars?|piso)\b|[0-9]+ ?%|guarantee|sure approval|loan officer|agent of moodeng|i am moodeng|we are moodeng/i.test(
         v
      )
   )
      return PROBLEM.line_words;
   return null;
}

export interface RecruitToday {
   replies: RecruitPerson[];
   due: RecruitPerson[];
   fresh: RecruitPerson[];
   /** How many more first messages today. */
   left: number;
}

/** Today's work: who answered, whose follow-up is due, then new people up to what is left of the cap. */
export function recruitToday(b: RecruitBoard): RecruitToday {
   const open = (p: RecruitPerson) => !b.stopped_today.includes(p.platform);
   const left = Math.max(0, b.cap - b.first_today);
   return {
      replies: b.people.filter((p) => p.stage === 'replied'),
      due: b.people.filter((p) => p.stage === 'contacted' && !p.followed_up && !!p.next_on && p.next_on <= b.today && open(p)),
      fresh: b.people.filter((p) => p.stage === 'checked' && open(p)).slice(0, left),
      left
   };
}

export type RecruitAnswer = { ok: true } | { ok: false; why: string };
const answer = (data: unknown): RecruitAnswer => {
   const o = obj(data);
   return o.ok === true ? { ok: true } : { ok: false, why: str(o.why) };
};

async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
   const { data, error } = await getSupabaseBrowserClient().rpc(fn as never, args as never);
   if (error) throw error;
   return data;
}

export const fetchRecruitBoard = async (): Promise<RecruitBoard> => parseRecruitBoard(await call('my_recruit_board', {}));
export const checkRecruitLink = async (link: string) => answer(await call('recruit_check_link', { p_link: link }));
export const addRecruit = async (p: { link: string; name: string; why: string; followers: RecruitFollowers }) =>
   answer(await call('recruit_add', { p: { ...p, checked: true } }));
export const recruitSent = async (id: string, text: number, line: string | null) =>
   answer(await call('recruit_sent', { p_id: id, p_text: text, p_line: line }));
export const moveRecruit = async (id: string, to: 'replied' | 'handed_over' | 'not_a_fit' | 'do_not_write') =>
   answer(await call('recruit_move', { p_id: id, p_to: to }));
export const recruitWarned = async (platform: RecruitPlatform) => answer(await call('recruit_warned', { p_platform: platform }));

export async function signRecruiterContract(contract: FollowUpContract, name: string): Promise<void> {
   const signed = parseFollowUpContract(
      await call('sign_recruiter_contract', {
         p_version: contract.version,
         p_sha256: contract.sha256 ?? '',
         p_name: name,
         p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 400) : null
      })
   );
   if (!signed?.signed) throw new Error('Not signed');
}

/** /creator?r=REF: ties the application to the person we wrote to. Never stands in the way of applying. */
export async function saveApplicationSource(applicationId: string, ref: string | null): Promise<void> {
   if (!ref || !/^[a-z0-9]{6,40}$/i.test(ref)) return;
   await call('creator_apply_source', { p_id: applicationId, p_ref: ref }).catch(() => undefined);
}

// ── The team's side (Admin → Affiliates) ───────────────────────────────────────────────────────────────
export interface AdminRecruitPerson extends Omit<RecruitPerson, 'wrote_at' | 'followed_up' | 'next_on'> {
   by: string;
   /** The page or the email belongs to an account of ours. Never shown to the recruiter. */
   member: boolean;
   app_number: string | null;
}
export interface AdminRecruitBoard {
   recruiters: { name: string; username: string; cap: number; access: string; signed: boolean }[];
   has_contract: boolean;
   has_texts: boolean;
   warnings: { platform: RecruitPlatform; by: string; at: string }[];
   people: AdminRecruitPerson[];
   counts: Record<'added' | 'wrote' | 'replied' | 'handed_over' | 'asked_to_stop' | 'approved' | 'active', number>;
}

export const fetchAdminRecruitBoard = async (): Promise<AdminRecruitBoard> => (await call('admin_recruit_board', {})) as AdminRecruitBoard;
export const stopRecruit = async (id: string): Promise<void> => void (await call('admin_recruit_stop', { p_id: id }));

// ── Made-up people for the preview (/recruit-preview, dev only) ────────────────────────────────────────
// The live texts are rows in app_private.recruit_texts; these are the same words, for the preview.
export const PROPOSED_TEXTS: RecruitText[] = [
   {
      id: 1,
      kind: 'first',
      lang: 'en',
      label: 'First message',
      body: 'Hi {{name}}! I’m {{me}}, and I work with Moodeng. We help working people in the Philippines cover the gap before payday with small amounts of credit, and build a credit record they keep. {{line}} We are looking for partners who tell their followers about us, and it is paid. May I send you the details? If not, just say so and I won’t write again.'
   },
   {
      id: 2,
      kind: 'follow_up',
      lang: 'en',
      label: 'Follow-up',
      body: 'Hi {{name}}, it’s {{me}} from Moodeng again. I wrote a few days ago about being a paid partner. Would you like the details? If not, no problem, this is my last message.'
   },
   {
      id: 3,
      kind: 'details',
      lang: 'en',
      label: 'How it works',
      body: 'Thank you! Here is how it works: you fill in a short form, our team looks at your page and agrees the pay with you directly, and you get your own code to share. You never collect money from anyone; people repay only inside their own Moodeng account. Filling in the form does not commit you to anything. The form: {{form}}'
   },
   {
      id: 4,
      kind: 'first',
      lang: 'fil',
      label: 'First message',
      body: 'Hi {{name}}! Ako si {{me}}, nagtatrabaho ako with Moodeng. Tumutulong kami sa mga may trabaho dito sa Pilipinas na makaraos hanggang sweldo gamit ang maliit na credit, at makabuo ng sarili nilang credit record. {{line}} Naghahanap kami ng partners na magkukuwento tungkol sa amin sa followers nila, at may bayad ito. Pwede ko bang i-send sa’yo ang details? Kung hindi, sabihin mo lang at hindi na ako magme-message ulit.'
   },
   {
      id: 5,
      kind: 'follow_up',
      lang: 'fil',
      label: 'Follow-up',
      body: 'Hi {{name}}, si {{me}} ulit ito from Moodeng. Nag-message ako noong nakaraan tungkol sa pagiging paid partner namin. Gusto mo bang makita ang details? Kung hindi, okay lang, ito na ang last message ko.'
   },
   {
      id: 6,
      kind: 'details',
      lang: 'fil',
      label: 'How it works',
      body: 'Salamat! Ganito siya: sagutan mo ang short form, titingnan ng team namin ang page mo at sila ang makikipag-usap sa’yo tungkol sa bayad, tapos may sarili kang code na ishe-share. Hindi ka kailanman maniningil o tatanggap ng pera kahit kanino; sa sarili nilang Moodeng account lang nagbabayad ang mga tao. Walang obligasyon kapag sinagutan mo ang form. Ito ang form: {{form}}'
   }
];

const person = (
   id: string,
   p: Partial<RecruitPerson> & Pick<RecruitPerson, 'name' | 'platform' | 'link' | 'why' | 'stage'>
): RecruitPerson => ({
   id,
   ref: `sample${id}`,
   followers: 'unknown',
   wrote_at: null,
   followed_up: false,
   next_on: null,
   ...p
});

export const RECRUIT_SAMPLE: RecruitBoard = {
   allowed: true,
   waiting: false,
   contract_needed: false,
   contract: null,
   me: 'Hana',
   cap: 10,
   first_today: 2,
   today: '2026-12-29',
   stopped_today: [],
   texts: PROPOSED_TEXTS,
   people: [
      person('1', {
         name: 'Ipon with Tess',
         platform: 'youtube',
         link: 'https://www.youtube.com/@sample-ipon',
         followers: '10k_50k',
         why: 'Weekly budgeting videos',
         stage: 'replied',
         wrote_at: '2026-12-27T03:00:00Z'
      }),
      person('2', {
         name: 'Sweldo Diaries',
         platform: 'tiktok',
         link: 'https://www.tiktok.com/@sample.sweldo',
         followers: '1k_10k',
         why: 'Shows how they split their pay every month',
         stage: 'contacted',
         wrote_at: '2026-12-25T03:00:00Z',
         next_on: '2026-12-29'
      }),
      person('3', {
         name: 'VA Life by Carlo',
         platform: 'facebook',
         link: 'https://www.facebook.com/sample.va.life',
         followers: '10k_50k',
         why: 'Tips for online workers, many honest questions under the posts',
         stage: 'checked'
      }),
      person('4', {
         name: 'Night Shift Kwento',
         platform: 'facebook',
         link: 'https://www.facebook.com/groups/sample-night-shift',
         followers: 'under_1k',
         why: 'A group of BPO workers, the owner answers everyone',
         stage: 'checked'
      }),
      person('5', {
         name: 'Tipid Kitchen',
         platform: 'instagram',
         link: 'https://www.instagram.com/sample_tipid',
         followers: '1k_10k',
         why: 'Cheap meals until payday',
         stage: 'handed_over'
      })
   ]
};
