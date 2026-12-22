// The Mahjid call list on /follow-up (George 2026-12-22): everyone who joined with the code MAHJID, to be called once and
// asked if they paid TarsiCash or gave money to someone. Server: followup_mahjid_list() / followup_mahjid_save()
// (migration 20261223090000_followup_mahjid.sql). Nothing here messages a borrower or changes a loan.
import { manilaDay, shortDay, usd } from '@/lib/followUpBoard';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type MahjidResult = 'paid_outside' | 'not_paid' | 'no_answer' | 'wrong_number';
/** 'contacted': set by hand when someone on the team already talked to them. Shown, never called. */
export type MahjidState = MahjidResult | 'contacted';

export interface MahjidRow {
   key: string;
   first_name: string;
   full_name: string | null;
   username: string | null;
   facebook_name: string | null;
   facebook_url: string | null;
   /** Digits only, or null. */
   phone: string | null;
   /** They confirmed the number: only then the speech names their loan. */
   phone_ok: boolean;
   /** The payment due next (USD), or null = no open loan. */
   owed: number | null;
   due_on: string | null;
   days_late: number;
   team_note: string | null;
   /** The newest saved result by anyone on the team, or null = not called yet. */
   result: MahjidState | null;
   amount_php: number | null;
   paid_on: string | null;
   note: string | null;
   called_at: string | null;
   by: string | null;
   /** Days on which someone called them. */
   tries: number;
}

export const MAHJID_RESULTS: { value: MahjidResult; label: string }[] = [
   { value: 'paid_outside', label: 'Paid someone' },
   { value: 'not_paid', label: 'Paid nobody' },
   { value: 'no_answer', label: 'No answer' },
   { value: 'wrong_number', label: 'Wrong number' }
];

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const day = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const positive = (v: unknown): number | null => {
   const n = v === null || v === undefined || v === '' ? NaN : Number(v);
   return Number.isFinite(n) && n > 0 ? n : null;
};

/** The server's reply as rows; null = not allowed or not readable. */
export function parseMahjidList(data: unknown): MahjidRow[] | null {
   const o = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
   if (o?.allowed !== true || !Array.isArray(o.rows)) return null;
   return (o.rows as Array<Record<string, unknown> | null>).flatMap((r): MahjidRow[] => {
      const key = str(r?.key);
      if (!r || !key) return [];
      const digits = typeof r.phone === 'string' ? r.phone.replace(/\D/g, '') : '';
      const called = typeof r.called_at === 'string' && !Number.isNaN(Date.parse(r.called_at)) ? r.called_at : null;
      const result = r.result === 'contacted' ? 'contacted' : (MAHJID_RESULTS.find((x) => x.value === r.result)?.value ?? null);
      const owed = positive(r.owed);
      return [
         {
            key,
            first_name: str(r.first_name) ?? 'Friend',
            full_name: str(r.full_name),
            username: str(r.username),
            facebook_name: str(r.facebook_name),
            facebook_url: typeof r.facebook_url === 'string' && /^https?:\/\//i.test(r.facebook_url) ? r.facebook_url : null,
            phone: digits.length >= 8 ? digits : null,
            phone_ok: digits.length >= 8 && r.phone_ok === true,
            owed,
            due_on: owed === null ? null : day(r.due_on),
            days_late: Math.max(0, Math.floor(Number(r.days_late) || 0)),
            team_note: str(r.team_note),
            result: called ? result : null,
            amount_php: positive(r.amount_php),
            paid_on: day(r.paid_on),
            note: str(r.note),
            called_at: called,
            by: str(r.by),
            tries: Math.max(0, Math.floor(Number(r.tries) || 0))
         }
      ];
   });
}

export async function fetchMahjidList(): Promise<MahjidRow[]> {
   const { data, error } = await getSupabaseBrowserClient().rpc('followup_mahjid_list' as never);
   if (error) throw error;
   const rows = parseMahjidList(data);
   if (!rows) throw new Error('No Mahjid list');
   return rows;
}

export interface MahjidAnswer {
   result: MahjidResult;
   amount_php: number | null;
   paid_on: string | null;
   note: string | null;
}

export async function saveMahjidCall(key: string, a: MahjidAnswer): Promise<void> {
   const paid = a.result === 'paid_outside';
   const { error } = await getSupabaseBrowserClient().rpc(
      'followup_mahjid_save' as never,
      {
         p_key: key,
         p_result: a.result,
         p_amount_php: paid ? a.amount_php : null,
         p_paid_on: paid ? a.paid_on : null,
         p_note: a.note?.trim().slice(0, 500) || null
      } as never
   );
   if (error) throw error;
}

/** Sample mode (and the card right after Save): the row with the answer on it. */
export const withAnswer = (row: MahjidRow, a: MahjidAnswer, now: Date = new Date()): MahjidRow => ({
   ...row,
   result: a.result,
   amount_php: a.result === 'paid_outside' ? a.amount_php : null,
   paid_on: a.result === 'paid_outside' ? a.paid_on : null,
   note: a.note?.trim() || null,
   called_at: now.toISOString(),
   by: 'You',
   tries: row.called_at && manilaDay(new Date(row.called_at)) === manilaDay(now) ? row.tries : row.tries + 1
});

export interface MahjidGroups {
   /** Not reached yet and they owe money: late first, then due soonest (the server's order). */
   owes: MahjidRow[];
   /** Not reached yet, no open loan. */
   others: MahjidRow[];
   /** No answer today: again tomorrow. */
   tomorrow: MahjidRow[];
   /** No number, or a wrong one: Facebook only. */
   no_phone: MahjidRow[];
   paid: MahjidRow[];
   done: MahjidRow[];
   /** Someone on the team already talked to them: no calls. */
   contacted: MahjidRow[];
}

/** Everyone is in exactly one group. */
export function groupMahjid(rows: MahjidRow[], now: Date = new Date()): MahjidGroups {
   const g: MahjidGroups = { owes: [], others: [], tomorrow: [], no_phone: [], paid: [], done: [], contacted: [] };
   const today = manilaDay(now);
   for (const r of rows) {
      if (r.result === 'contacted') g.contacted.push(r);
      else if (r.result === 'paid_outside') g.paid.push(r);
      else if (r.result === 'not_paid') g.done.push(r);
      else if (r.result === 'wrong_number' || !r.phone) g.no_phone.push(r);
      else if (r.result === 'no_answer' && r.called_at && manilaDay(new Date(r.called_at)) === today) g.tomorrow.push(r);
      else if (r.owed !== null) g.owes.push(r);
      else g.others.push(r);
   }
   return g;
}

/** "3 of 184 answered · 2 paid someone (₱2,120)" */
export function mahjidProgress(rows: MahjidRow[]): string {
   const paid = rows.filter((r) => r.result === 'paid_outside');
   const answered = paid.length + rows.filter((r) => r.result === 'not_paid').length;
   const sum = paid.reduce((n, r) => n + (r.amount_php ?? 0), 0);
   const toCall = rows.filter((r) => r.result !== 'contacted').length;
   const parts = [`${answered} of ${toCall} answered`];
   if (paid.length) parts.push(`${paid.length} paid someone${sum > 0 ? ` (${php(sum)})` : ''}`);
   return parts.join(' · ');
}

export const php = (n: number): string => `₱${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** "Paid someone ₱1,060 on Dec 20 · You, Dec 22", or null when not called yet. */
export function mahjidResultLine(r: MahjidRow): string | null {
   if (!r.result || !r.called_at) return null;
   if (r.result === 'contacted') return `${r.by ?? 'The team'} already contacted them`;
   let text = MAHJID_RESULTS.find((x) => x.value === r.result)?.label ?? '';
   if (r.amount_php) text += ` ${php(r.amount_php)}`;
   if (r.paid_on) text += ` on ${shortDay(r.paid_on)}`;
   if (r.result === 'no_answer' && r.tries > 1) text += ` on ${r.tries} days`;
   return `${text} · ${r.by ? `${r.by}, ` : ''}${shortDay(manilaDay(new Date(r.called_at)))}`;
}

export type SpeechLanguage = 'taglish' | 'english';
export interface MahjidSpeech {
   lines: string[];
   /** What to ask when they say yes. */
   if_yes: string;
}

/** What she reads out for this person: their name, and their loan when the number is confirmed as theirs. */
export function mahjidSpeech(r: MahjidRow, language: SpeechLanguage): MahjidSpeech {
   const loan = r.phone_ok && r.owed !== null && r.due_on ? { owed: usd(r.owed), day: shortDay(r.due_on), late: r.days_late > 0 } : null;
   if (language === 'english') {
      return {
         lines: [
            `Hi, am I talking to ${r.first_name}? This is the Moodeng team.`,
            "You joined Moodeng with Mahjid's code. Mahjid no longer works with us.",
            'TarsiCash is not Moodeng. Money sent there did not reach us.',
            'Did you pay through TarsiCash, or give money to Mahjid or anyone else?',
            loan
               ? `Your Moodeng payment of ${loan.owed} ${loan.late ? 'was' : 'is'} due on ${loan.day}. Please pay only in your own account at moodeng.app.`
               : 'If anyone asks you to pay them for Moodeng, please do not pay. Tell us first.'
         ],
         if_yes: 'How much did you pay, and on what day? Please keep your receipt. I will tell the team.'
      };
   }
   return {
      lines: [
         `Hi po, si ${r.first_name} po ba ito? Moodeng team po ito.`,
         'Sumali po kayo sa Moodeng gamit ang code ni Mahjid. Hindi na po siya kasama sa Moodeng.',
         'Hindi po sa Moodeng ang TarsiCash. Hindi po nakarating sa amin ang perang ipinadala doon.',
         'Nagbayad po ba kayo sa TarsiCash, o nagbigay ng pera kay Mahjid o sa iba?',
         loan
            ? `Yung bayad po ninyo sa Moodeng na ${loan.owed} ay due ${loan.late ? 'noong' : 'sa'} ${loan.day}. Sa sarili ninyong account lang po sa moodeng.app magbayad.`
            : 'Kung may humingi po ng bayad para sa Moodeng, huwag po kayong magbayad. Sabihin po muna sa amin.'
      ],
      if_yes: 'Magkano po ang binayad ninyo, at anong araw? Pakitago po ang resibo. Sasabihin ko po sa team.'
   };
}

const sampleRow = (r: Partial<MahjidRow> & Pick<MahjidRow, 'key' | 'first_name'>): MahjidRow => ({
   full_name: `${r.first_name} Sample`,
   username: null,
   facebook_name: `${r.first_name} Sample`,
   facebook_url: null,
   phone: null,
   phone_ok: r.phone != null,
   owed: null,
   due_on: null,
   days_late: 0,
   team_note: null,
   result: null,
   amount_php: null,
   paid_on: null,
   note: null,
   called_at: null,
   by: null,
   tries: 0,
   ...r
});

/** /follow-up-preview: made-up people. */
export const MAHJID_SAMPLE: MahjidRow[] = [
   sampleRow({ key: 'm1', first_name: 'Testa', phone: '639170000001', owed: 22, due_on: '2026-12-17', days_late: 5 }),
   sampleRow({ key: 'm2', first_name: 'Fakey', phone: '639170000002', owed: 16.5, due_on: '2026-12-28' }),
   sampleRow({ key: 'm3', first_name: 'Mocky', phone: '639170000003' }),
   sampleRow({ key: 'm4', first_name: 'Nemo' }),
   sampleRow({
      key: 'm5',
      first_name: 'Dummy',
      phone: '639170000005',
      owed: 16.5,
      due_on: '2026-12-24',
      result: 'paid_outside',
      amount_php: 1060,
      paid_on: '2026-12-20',
      note: 'Sent by GCash, has the receipt',
      called_at: '2026-12-22T03:00:00Z',
      by: 'You',
      tries: 1
   }),
   sampleRow({
      key: 'm7',
      first_name: 'Madeup',
      phone: '639170000007',
      owed: 22,
      due_on: '2026-12-12',
      days_late: 10,
      result: 'contacted',
      called_at: '2026-12-22T03:00:00Z',
      by: 'George'
   }),
   sampleRow({
      key: 'm6',
      first_name: 'Proxy',
      phone: '639170000006',
      result: 'not_paid',
      called_at: '2026-12-22T03:10:00Z',
      by: 'You',
      tries: 1
   })
];
