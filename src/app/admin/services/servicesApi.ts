import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { Checked, ServiceRow } from '../../../../supabase/functions/_shared/serviceRules';

// Admin → Money → Paid services: the list with what the checker last saw (admin_company_services), a new look at every
// service (the service-watch function), and the few things a person can change.

/** One service: what we typed about it, and what the checker last saw. No `check` = never looked at yet. */
export type PaidService = ServiceRow & {
   what_for: string;
   if_it_stops: string | null;
   note: string | null;
   check: (Checked & { checked_at: string }) | null;
};

export type ServicePatch = Partial<Pick<PaidService, 'price' | 'pay_every' | 'next_on' | 'low_at' | 'note' | 'seen_balance'>>;

/** The database does not have the list yet. */
export class ServicesOffError extends Error {}

const NUMBERS = ['price', 'low_at', 'seen_balance'] as const;
const numberOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));

/** Every service, in the order of the list. Throws when it could not be read: an empty list must mean "none". */
export async function loadServices(): Promise<PaidService[]> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_company_services' as never);
   if (error) {
      const { code, message } = error as { code?: string; message: string };
      if (code === 'PGRST202') throw new ServicesOffError(message);
      throw new Error(message);
   }
   return ((data ?? []) as PaidService[]).map((service) => ({
      ...service,
      ...Object.fromEntries(NUMBERS.map((field) => [field, numberOrNull(service[field])]))
   })) as PaidService[];
}

/** Asks for a new look at every service. The server looks at most once a minute; `again` is for right after a change. */
export async function lookAgain(again = false): Promise<void> {
   const { error } = await getSupabaseBrowserClient().functions.invoke('service-watch', { body: again ? { again: true } : {} });
   if (error) throw error;
}

export async function saveService(key: string, patch: ServicePatch): Promise<void> {
   const { error } = await getSupabaseBrowserClient().rpc('admin_save_company_service' as never, { p_key: key, p_patch: patch } as never);
   if (error) throw new Error((error as { message: string }).message);
}
