// Paid services: the rules. What a status page's answer means, when the next payment is, how long the credit lasts,
// what needs us and what the team chat is told. Pure: no network, no Deno, so src/test can load it.
// The reads are in serviceReads.ts, the function is service-watch, the page is Admin → Money → Paid services.

export type ServiceStatus = 'up' | 'trouble' | 'down' | 'unknown';
export type Unit = 'USD' | 'PHP' | 'THB' | 'ETH' | 'texts';

/** What we know and typed (public.company_services). */
export type ServiceRow = {
   key: string;
   name: string;
   in_use: boolean;
   pays: 'plan' | 'credit' | 'usage' | 'free';
   price: number | null;
   price_currency: 'USD' | 'PHP' | 'THB';
   pay_every: 'month' | 'year' | null;
   next_on: string | null;
   next_is: 'payment' | 'ends';
   unit: Unit | null;
   low_at: number | null;
   pay_url: string | null;
   seen_balance: number | null;
   seen_on: string | null;
};

/** What one look at a service found. A missing field = this service does not say. */
export type Reading = {
   status?: ServiceStatus;
   statusWords?: string;
   balance?: number;
   used?: number;
   usedLimit?: number;
   usedWords?: string;
   /** The limit is reached and the service said so. */
   over?: boolean;
   /** Close to its limit. */
   near?: boolean;
   /** What it used was not asked again this time: the last numbers stay. */
   keep?: boolean;
   /** How much of the credit goes in a day, when we can count it ourselves. */
   perDay?: number;
   /** The next payment day, from the service itself (YYYY-MM-DD). */
   nextOn?: string;
   /** Its credit could not be read, in plain words. */
   unread?: string;
   /** Something we switched on there is off, in plain words. Null = we looked and it is on; left out = not known now. */
   off?: string | null;
};

export type Need = {
   kind: 'empty' | 'low' | 'short' | 'over' | 'near' | 'down' | 'off' | 'due' | 'unread';
   level: 'now' | 'soon';
   words: string;
};
export type Told = Partial<Record<Need['kind'], string>>;

/** What we saved last time (public.company_service_checks). */
export type Before = {
   status: ServiceStatus;
   status_since: string | null;
   balance: number | null;
   balance_at: string | null;
   unread_since: string | null;
   used?: number | null;
   used_limit?: number | null;
   used_words?: string | null;
   unread?: string | null;
   needs?: Need[];
   told: Told;
} | null;

export type Checked = {
   status: ServiceStatus;
   status_words: string | null;
   status_since: string;
   balance: number | null;
   balance_at: string | null;
   used: number | null;
   used_limit: number | null;
   used_words: string | null;
   days_left: number | null;
   next_on: string | null;
   unread: string | null;
   unread_since: string | null;
   needs: Need[];
};

const DAY_MS = 86_400_000;
/** A payment this many days away or nearer is worth a word. */
export const DUE_DAYS = 3;
/** Credit that lasts this many days or fewer is worth a word, whatever the amount. */
export const LAST_DAYS = 7;
/** A status page that says "down" counts once it has said so this long: two looks, so a blip is not a post. */
const DOWN_FOR_MS = 14 * 60_000;
const UNREAD_FOR_MS = DAY_MS;

/** The day in Bangkok, YYYY-MM-DD. */
export const bangkokDay = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const daysUntil = (day: string, today: string) => Math.round((dayMs(day) - dayMs(today)) / DAY_MS);

/** The payment day that comes next: the day we know, moved on by whole months or years. The 31st is the 30th in April. */
export const comingDay = (known: string | null, every: 'month' | 'year' | null, today: string): string | null => {
   if (!known) return null;
   if (!every || known >= today) return known;
   const [y, m, d] = known.split('-').map(Number);
   const step = every === 'month' ? 1 : 12;
   for (let n = step; n <= 12 * 50; n += step) {
      const months = y * 12 + (m - 1) + n;
      const year = Math.floor(months / 12);
      const month = months % 12;
      const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const day = `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
      if (day >= today) return day;
   }
   return null;
};

/**
 * How much of the credit goes in a day, from one saved reading a day. A rise is a top-up and is left out.
 * Null before three days are saved, or when nothing was used: then nobody can say how long it lasts.
 */
export const usePerDay = (days: Array<{ day: string; balance: number }>): number | null => {
   const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
   if (sorted.length < 2) return null;
   const span = daysUntil(sorted[sorted.length - 1].day, sorted[0].day);
   if (span < 3) return null;
   const spent = sorted.slice(1).reduce((sum, row, i) => sum + Math.max(0, sorted[i].balance - row.balance), 0);
   return spent > 0 ? spent / span : null;
};

const SIGN: Record<'USD' | 'PHP' | 'THB', string> = { USD: '$', PHP: '₱', THB: '฿' };
/** "$12.50" / "₱1,200.00" / "320 texts" / "0.0021 ETH" */
export const amountWords = (amount: number, unit: Unit): string => {
   if (unit === 'texts') return `${Math.floor(amount).toLocaleString('en-US')} ${Math.floor(amount) === 1 ? 'text' : 'texts'}`;
   if (unit === 'ETH') return `${amount.toFixed(4)} ETH`;
   return `${amount < 0 ? '-' : ''}${SIGN[unit]}${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
/** "$20" / "$12.50": a price without empty cents. */
export const priceWords = (price: number, currency: 'USD' | 'PHP' | 'THB') => amountWords(price, currency).replace(/\.00$/, '');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const dayWords = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
export const inDays = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

/** One look at a service, with what we knew → what to save, and what needs us. */
export const judge = (
   row: ServiceRow,
   reading: Reading,
   before: Before,
   days: Array<{ day: string; balance: number }>,
   now: number
): Checked => {
   const at = new Date(now).toISOString();
   const today = bangkokDay(now);
   const status = reading.status ?? 'unknown';
   const statusSince = before?.status === status && before.status_since ? before.status_since : at;
   // Not readable just now: the last number stays, with its own time, never a zero.
   const live = reading.balance ?? before?.balance ?? null;
   const liveAt = reading.balance !== undefined ? at : live === null ? null : (before?.balance_at ?? null);
   const balance = live ?? row.seen_balance;
   const perDay = reading.perDay ?? usePerDay(days);
   const daysLeft = balance !== null && balance > 0 && perDay ? Math.floor(balance / perDay) : null;
   const nextOn = reading.nextOn ?? comingDay(row.next_on, row.pay_every, today);
   const kept = reading.keep ? before : null;
   const used = reading.used ?? kept?.used ?? null;
   const usedWords = reading.usedWords ?? kept?.used_words ?? null;
   const unread = reading.unread ?? kept?.unread ?? null;
   const unreadSince = unread ? (before?.unread_since ?? at) : null;

   const needs: Need[] = [];
   if (row.in_use) {
      if (status === 'down' && now - Date.parse(statusSince) >= DOWN_FOR_MS)
         needs.push({ kind: 'down', level: 'now', words: reading.statusWords ?? 'Not working' });
      // Could not look just now: what we knew stays, so the same thing is not told twice.
      const off = reading.off === undefined ? before?.needs?.find((need) => need.kind === 'off')?.words : reading.off;
      if (off) needs.push({ kind: 'off', level: 'soon', words: off });
      if (reading.over) needs.push({ kind: 'over', level: 'now', words: usedWords ?? 'The plan is full' });
      else if (reading.near) needs.push({ kind: 'near', level: 'soon', words: usedWords ?? 'Close to its limit' });
      if (balance !== null && row.unit && row.pays !== 'free') {
         const left = amountWords(balance, row.unit);
         const lasts =
            daysLeft === null ? '' : daysLeft === 0 ? ', less than a day' : `, about ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`;
         if (balance <= 0) needs.push({ kind: 'empty', level: 'now', words: 'No credit left' });
         else if ((row.low_at !== null && balance < row.low_at) || (daysLeft !== null && daysLeft <= LAST_DAYS))
            needs.push({ kind: 'low', level: 'soon', words: `${left} left${lasts}` });
      }
      if (nextOn) {
         const n = daysUntil(nextOn, today);
         // The plan is paid from the credit in the account: is there enough for it?
         const short = row.pays === 'plan' && row.price && row.unit === row.price_currency && balance !== null && balance < row.price;
         if (n >= 0 && n <= LAST_DAYS && row.next_is === 'payment' && short)
            needs.push({
               kind: 'short',
               level: 'now',
               words: `${priceWords(row.price!, row.price_currency)} is due on ${dayWords(nextOn)}, the account has ${amountWords(balance!, row.unit!)}`
            });
         else if (n >= 0 && n <= DUE_DAYS) {
            // Billed by use, or with use on top of the plan: the price alone would not say what is coming.
            const soFar = !row.unit && used !== null && usedWords ? `. ${usedWords}` : '';
            needs.push({
               kind: 'due',
               level: 'soon',
               words:
                  row.next_is === 'ends'
                     ? `Ends ${n <= 1 ? inDays(n) : `on ${dayWords(nextOn)}`}`
                     : `${row.price ? `${priceWords(row.price, row.price_currency)} is` : 'Payment'} due ${n <= 1 ? inDays(n) : `on ${dayWords(nextOn)}`}${soFar}`
            });
         }
      }
      if (unread && unreadSince && now - Date.parse(unreadSince) >= UNREAD_FOR_MS)
         needs.push({ kind: 'unread', level: 'soon', words: `We can't read its credit: ${unread}` });
   }

   return {
      status,
      status_words: reading.statusWords ?? null,
      status_since: statusSince,
      balance: live,
      balance_at: liveAt,
      used,
      used_limit: reading.usedLimit ?? kept?.used_limit ?? null,
      used_words: usedWords,
      days_left: daysLeft,
      next_on: nextOn,
      unread,
      unread_since: unreadSince,
      needs
   };
};

/** One warning, once: a payment warns again for its next day, credit warns again after a top-up. */
const mark = (need: Need, nextOn: string | null) => (need.kind === 'due' || need.kind === 'short' ? (nextOn ?? 'due') : 'yes');

export type ToTell = { key: string; name: string; needs: Need[]; back: boolean; told: Told; pay_url: string | null };

/**
 * What the team chat does not know yet about one service, and what to remember once it does. `day` = daytime in
 * Bangkok: at night only what cannot wait is said, the rest keeps until morning.
 */
export const toTell = (row: ServiceRow, checked: Checked, told: Told, day: boolean): ToTell => {
   const fresh = checked.needs.filter((need) => told[need.kind] !== mark(need, checked.next_on) && (day || need.level === 'now'));
   const next: Told = {};
   for (const need of checked.needs) {
      if (fresh.includes(need)) next[need.kind] = mark(need, checked.next_on);
      else if (told[need.kind]) next[need.kind] = told[need.kind];
   }
   // Its status page being out of reach is not "works again": wait until it says so.
   const back = Boolean(told.down) && (checked.status === 'up' || checked.status === 'trouble');
   if (told.down && !back && !next.down) next.down = told.down;
   return { key: row.key, name: row.name, needs: fresh, back, told: next, pay_url: row.pay_url };
};

/** The post for the team chat, or null when there is nothing new. */
export const postText = (items: ToTell[]): string | null => {
   const lines = [
      ...items.filter((item) => item.needs.some((need) => need.level === 'now')),
      ...items.filter((item) => item.needs.length && !item.needs.some((need) => need.level === 'now'))
   ].map(
      (item) =>
         `${item.needs.some((need) => need.level === 'now') ? '🔴' : '🟡'} ${item.name}: ${item.needs.map((need) => need.words).join('. ')}`
   );
   const back = items.filter((item) => item.back).map((item) => `✅ ${item.name} works again`);
   return lines.length || back.length ? ['Paid services', ...lines, ...back].join('\n') : null;
};

// ---- What the bills say ----

const NEAR = 80;
/** Alchemy's usage summary: dollars since the 1st, and how much of our own cap that is (admin-api, "Get usage summary"). */
export const fromAlchemy = (json: unknown): Reading => {
   const data = (
      json as {
         data?: { totals?: { monthToDate?: { usd?: unknown } }; usageLimit?: { limit?: unknown; used?: unknown; percentUsed?: unknown } };
      } | null
   )?.data;
   const usd = data?.totals?.monthToDate?.usd;
   const used = usd === undefined || usd === null || usd === '' ? NaN : Number(usd);
   if (!Number.isFinite(used)) return {};
   const cap = data?.usageLimit;
   const share =
      typeof cap?.percentUsed === 'number'
         ? cap.percentUsed
         : Number(cap?.limit) > 0
           ? (Number(cap?.used) / Number(cap?.limit)) * 100
           : NaN;
   const known = Number.isFinite(share);
   return {
      used,
      usedWords: `${amountWords(used, 'USD')} used this month${known ? `, ${Math.floor(share)}% of the limit we set` : ''}`,
      over: known && share >= 100,
      near: known && share >= NEAR && share < 100
   };
};

/** Alchemy's list of alerts ("List team webhooks"): is the one that tells us about repayments on? It pauses them at a limit. */
export const fromAlchemyAlerts = (json: unknown, id: string): Reading => {
   const list = (json as { data?: Array<{ id?: unknown; is_active?: unknown }> } | null)?.data;
   if (!Array.isArray(list)) return {};
   const ours = list.find((alert) => alert.id === id);
   if (ours && typeof ours.is_active !== 'boolean') return {};
   if (ours?.is_active) return { off: null };
   return { off: `The repayment alert is ${ours ? 'paused' : 'gone'}: repayments show up minutes later, not in seconds` };
};

/** The billing month of a Vercel team, in ms. Null when it does not say. */
export const vercelPeriod = (team: unknown): { start: number; end: number } | null => {
   const period = (team as { billing?: { period?: { start?: unknown; end?: unknown } | null } } | null)?.billing?.period;
   return typeof period?.start === 'number' && typeof period.end === 'number' ? { start: period.start, end: period.end } : null;
};

/** Vercel's charges, one JSON object a line. What we used, and the part the plan's own credit did not cover. */
export const fromVercelCharges = (lines: string): Reading => {
   let used = 0;
   let onTop = 0;
   for (const line of lines.split('\n')) {
      if (!line.trim()) continue;
      const row = JSON.parse(line) as { ChargeCategory?: string; EffectiveCost?: unknown; BilledCost?: unknown };
      if (row.ChargeCategory !== 'Usage') continue;
      used += Number(row.EffectiveCost) || 0;
      onTop += Number(row.BilledCost) || 0;
   }
   const extra = onTop >= 0.005 ? `, ${amountWords(onTop, 'USD')} of it on top of the plan` : ', all inside the plan';
   return { used, usedWords: `${amountWords(used, 'USD')} used this month${extra}` };
};

// ---- What the status pages say ----

/** The usual status page (/api/v2/status.json). "minor" is one part or one region: shown, never an alarm. */
export const fromStatusPage = (json: unknown): Reading => {
   const status = (json as { status?: { indicator?: unknown; description?: unknown } } | null)?.status;
   const level = String(status?.indicator ?? '');
   const words = typeof status?.description === 'string' && status.description ? status.description.slice(0, 120) : undefined;
   if (level === 'none') return { status: 'up', statusWords: 'Working' };
   if (level === 'major' || level === 'critical') return { status: 'down', statusWords: words ?? 'Outage' };
   if (level === 'minor' || level === 'maintenance') return { status: 'trouble', statusWords: words ?? 'Small problem' };
   return { status: 'unknown' };
};

/**
 * The same status page with its parts (/api/v2/summary.json), judged only by the part we use: a network we never touch
 * being down is not our outage. When the page no longer lists that part, the whole page counts again.
 */
export const fromStatusPart = (json: unknown, part: string): Reading => {
   const parts = (json as { components?: Array<{ name?: unknown; status?: unknown }> } | null)?.components;
   const level = Array.isArray(parts) ? parts.find((p) => p.name === part)?.status : undefined;
   if (level === 'operational') return { status: 'up', statusWords: 'Working' };
   if (level === 'major_outage' || level === 'partial_outage')
      return { status: 'down', statusWords: `${part}: ${level === 'major_outage' ? 'outage' : 'partly down'}` };
   if (level === 'degraded_performance') return { status: 'trouble', statusWords: `${part}: slow` };
   if (level === 'under_maintenance') return { status: 'trouble', statusWords: `${part}: maintenance` };
   return fromStatusPage(json);
};

/** The other usual kind (/api/v1/summary, incident.io): the incidents that are open now. */
export const fromIncidentPage = (json: unknown): Reading => {
   const open = (json as { ongoing_incidents?: Array<{ name?: string; current_worst_impact?: string }> } | null)?.ongoing_incidents;
   if (!Array.isArray(open)) return { status: 'unknown' };
   if (!open.length) return { status: 'up', statusWords: 'Working' };
   const worst = open.find((i) => i.current_worst_impact === 'full_outage') ?? open[0];
   return {
      status: worst.current_worst_impact === 'full_outage' ? 'down' : 'trouble',
      statusWords: (worst.name ?? 'It reports a problem').slice(0, 120)
   };
};

/** Meta's own list (metastatus.com/data/orgs.json), for the parts we use. */
export const fromMeta = (json: unknown, parts: string[]): Reading => {
   const orgs = (Array.isArray(json) ? json : []) as Array<{
      id?: string;
      name?: string;
      services?: Array<{ name?: string; status?: string }>;
   }>;
   const ours = orgs.filter((org) => parts.includes(String(org.id)));
   if (ours.length !== parts.length) return { status: 'unknown' };
   const bad = ours.flatMap((org) =>
      (org.services ?? [])
         .filter((s) => !/^no known issues$/i.test(String(s.status ?? '')))
         .map((s) => ({ where: `${org.name}: ${s.name}`, what: String(s.status ?? '') }))
   );
   if (!bad.length) return { status: 'up', statusWords: 'Working' };
   return {
      status: bad.some((b) => /major/i.test(b.what)) ? 'down' : 'trouble',
      statusWords: `${bad[0].where}, ${bad[0].what.toLowerCase()}`.slice(0, 120)
   };
};

/** Google Cloud's list of incidents: is one open now that touches Gemini? */
export const fromGoogle = (json: unknown): Reading => {
   if (!Array.isArray(json)) return { status: 'unknown' };
   const open = (
      json as Array<{ end?: string; external_desc?: string; status_impact?: string; affected_products?: Array<{ title?: string }> }>
   ).find((i) => !i.end && (i.affected_products ?? []).some((p) => /gemini/i.test(p.title ?? '')));
   if (!open) return { status: 'up', statusWords: 'Working' };
   return {
      status: open.status_impact === 'SERVICE_OUTAGE' ? 'down' : 'trouble',
      statusWords: (open.external_desc ?? 'Google reports a problem').replace(/\s+/g, ' ').slice(0, 120)
   };
};

/** A status page that is only a web page: the sentence it shows when all is well, else what it says is wrong. */
export const fromPage = (html: string): Reading => {
   const text = html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
   if (/all (systems|services) (are )?(operational|online)/i.test(text)) return { status: 'up', statusWords: 'Working' };
   const bad = text.match(
      /(some (systems|services)[^.!]{0,60}|partial(ly)? (outage|degraded)[^.!]{0,40}|major outage|degraded performance)/i
   )?.[0];
   if (bad) return { status: /major/i.test(bad) ? 'down' : 'trouble', statusWords: bad.trim().slice(0, 120) };
   return { status: 'unknown' };
};
