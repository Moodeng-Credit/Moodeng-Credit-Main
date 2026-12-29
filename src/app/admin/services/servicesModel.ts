import type { PaidService, ServicePatch } from '@/app/admin/services/servicesApi';

import { amountWords, daysUntil, dayWords, inDays, priceWords } from '../../../../supabase/functions/_shared/serviceRules';

// Paid services: how the list is cut up and worded. What needs us is decided once, by the checker
// (supabase/functions/_shared/serviceRules.ts), so the page, Home and the team chat always say the same.

export type Tone = 'good' | 'warn' | 'bad' | 'plain';

const STATUS: Record<string, { tone: Tone; words: string }> = {
   up: { tone: 'good', words: 'Working' },
   trouble: { tone: 'warn', words: 'Small problem' },
   down: { tone: 'bad', words: 'Not working' },
   unknown: { tone: 'plain', words: 'Not known' }
};
export const statusOf = (service: PaidService): { tone: Tone; words: string } => {
   const known = STATUS[service.check?.status ?? 'unknown'];
   return { tone: known.tone, words: (service.check?.status !== 'unknown' && service.check?.status_words) || known.words };
};

/** "20 seconds ago" / "3 minutes ago" / "2 hours ago" / "4 days ago" */
export const ago = (iso: string, now: number): string => {
   const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
   const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
   if (seconds < 60) return seconds < 10 ? 'just now' : say(seconds, 'second');
   if (seconds < 3600) return say(Math.floor(seconds / 60), 'minute');
   if (seconds < 86_400) return say(Math.floor(seconds / 3600), 'hour');
   return say(Math.floor(seconds / 86_400), 'day');
};

const OLD_READ_MS = 3_600_000;

/** What is left in it: the amount, and one quiet line on how sure or how long. Null = there is no credit to run out. */
export const creditOf = (service: PaidService, now: number): { amount: string | null; line: string | null } | null => {
   const { check, unit } = service;
   const lasts =
      check?.days_left != null ? `about ${check.days_left.toLocaleString('en-US')} ${check.days_left === 1 ? 'day' : 'days'}` : null;
   if (unit && check?.balance != null) {
      const old = check.balance_at && now - Date.parse(check.balance_at) > OLD_READ_MS ? `read ${ago(check.balance_at, now)}` : null;
      return { amount: amountWords(Number(check.balance), unit), line: old ?? lasts ?? check.used_words };
   }
   if (unit && service.seen_balance !== null)
      return {
         amount: amountWords(service.seen_balance, unit),
         line: service.seen_on ? `seen by us on ${dayWords(service.seen_on)}` : null
      };
   if (check?.used_words) return { amount: null, line: check.used_words };
   if (check?.unread) return { amount: null, line: `Can’t read it: ${check.unread}` };
   return service.pays === 'credit' ? { amount: null, line: 'Can’t be read live. Type what you see.' } : null;
};

/** When it is paid next, and how much. */
export const paymentOf = (service: PaidService, today: string): { when: string; line: string | null } | null => {
   const day = service.check?.next_on ?? service.next_on;
   const every = service.pay_every ? `a ${service.pay_every}` : null;
   const price = service.price ? [priceWords(service.price, service.price_currency), every].filter(Boolean).join(' ') : null;
   if (!day || (day < today && !service.pay_every)) return price ? { when: price, line: 'day not known' } : null;
   const n = daysUntil(day, today);
   const soon = n < 60 ? inDays(n) : day.slice(0, 4);
   return { when: `${service.next_is === 'ends' ? 'Ends ' : ''}${dayWords(day)}`, line: [price, soon].filter(Boolean).join(', ') };
};

export type ServiceGroups = { needs: PaidService[]; paid: PaidService[]; free: PaidService[]; off: PaidService[] };

/** What needs us on top, worst first; then what we pay for, the free ones we depend on, and what we do not use now. */
export const groupServices = (services: PaidService[]): ServiceGroups => {
   const used = services.filter((s) => s.in_use);
   const urgent = (s: PaidService) => (s.check?.needs.some((need) => need.level === 'now') ? 0 : 1);
   return {
      needs: used.filter((s) => s.check?.needs.length).sort((a, b) => urgent(a) - urgent(b)),
      paid: used.filter((s) => s.pays !== 'free'),
      free: used.filter((s) => s.pays === 'free'),
      off: services.filter((s) => !s.in_use)
   };
};

/** The coming payments, the nearest first. */
export const comingPayments = (services: PaidService[], today: string) =>
   services
      .filter((s) => s.in_use && s.next_is === 'payment')
      .flatMap((service) => {
         const day = service.check?.next_on ?? service.next_on;
         return day && day >= today ? [{ service, day, inDays: daysUntil(day, today) }] : [];
      })
      .sort((a, b) => a.day.localeCompare(b.day));

/** The plans with a fixed price, in dollars a month; a yearly one counts for a twelfth. Prices in other money are left out. */
export const monthlyPlans = (services: PaidService[]): { usd: number; plans: number } => {
   const plans = services.filter((s) => s.in_use && s.price && s.pay_every && s.price_currency === 'USD' && s.next_is === 'payment');
   return { usd: plans.reduce((sum, s) => sum + s.price! / (s.pay_every === 'year' ? 12 : 1), 0), plans: plans.length };
};

export type Overall = { tone: Tone; words: string };
/** The one line on top, like a status page. */
export const overall = (services: PaidService[]): Overall => {
   const used = services.filter((s) => s.in_use);
   const count = (status: string) => used.filter((s) => s.check?.status === status);
   const down = count('down');
   const trouble = count('trouble');
   const unknown = used.filter((s) => !s.check || s.check.status === 'unknown');
   const names = (list: PaidService[]) => (list.length > 2 ? `${list.length} services` : list.map((s) => s.name).join(' and '));
   if (down.length) return { tone: 'bad', words: `${names(down)} ${down.length === 1 ? 'is' : 'are'} not working` };
   if (trouble.length) return { tone: 'warn', words: `Working, with a small problem at ${names(trouble)}` };
   if (unknown.length === used.length) return { tone: 'plain', words: 'Not checked yet' };
   return {
      tone: 'good',
      words: unknown.length ? `All ${used.length - unknown.length} we can check are working` : 'Everything is working'
   };
};

export type ServiceForm = { price: string; pay_every: string; next_on: string; low_at: string; seen_balance: string; note: string };
export const formOf = (service: PaidService): ServiceForm => ({
   price: service.price?.toString() ?? '',
   pay_every: service.pay_every ?? '',
   next_on: service.next_on ?? '',
   low_at: service.low_at?.toString() ?? '',
   seen_balance: service.seen_balance?.toString() ?? '',
   note: service.note ?? ''
});

/** Only what changed. A number that is not one gives an error in words instead. */
export const patchOf = (service: PaidService, form: ServiceForm): { patch: ServicePatch } | { error: string } => {
   const was = formOf(service);
   const patch: Record<string, unknown> = {};
   for (const [field, label] of [
      ['price', 'price'],
      ['low_at', 'warning amount'],
      ['seen_balance', 'credit']
   ] as const) {
      const text = form[field].trim().replace(/[$₱฿,]/g, '');
      if (text === was[field]) continue;
      if (text && !/^\d+(\.\d+)?$/.test(text)) return { error: `The ${label} must be a number.` };
      patch[field] = text ? Number(text) : null;
   }
   if (form.pay_every !== was.pay_every) patch.pay_every = form.pay_every || null;
   if (form.next_on !== was.next_on) patch.next_on = form.next_on || null;
   if (form.note.trim() !== was.note) patch.note = form.note.trim() || null;
   return { patch: patch as ServicePatch };
};
