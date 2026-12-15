// Admin "Income check": the database calls. Read only. The RPCs check that the caller is an admin
// (migrations 20261129200000_income_intake.sql and 20261130130000_admin_income_check_fields.sql).
import {
   type IncomeCheckDetail,
   type IncomeCheckRow,
   type RawListRow,
   toDetail,
   toListRows
} from '@/app/admin/incomeCheck/incomeCheckModel';
import { openPdfCopy } from '@/app/admin/openPdfCopy';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type RpcError = { code?: string; message?: string } | null;
const rpc = (name: string, args: Record<string, unknown>) =>
   getSupabaseBrowserClient().rpc(name as never, args as never) as unknown as Promise<{ data: unknown; error: RpcError }>;

/** The function is not on the database yet (migration not applied). */
export const isMissingFn = (error: RpcError) =>
   Boolean(
      error &&
      (error.code === '42883' || error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message ?? ''))
   );

const fail = (error: RpcError) =>
   new Error(isMissingFn(error) ? 'The Income check is not on the database yet.' : (error?.message ?? 'Could not load'));

/** Handles and the AI's words; a missing function (the new migration not applied yet) just means no handles. */
async function people(ids: string[]): Promise<unknown> {
   if (!ids.length) return [];
   const { data, error } = await rpc('admin_income_check_people', { p_ids: ids.slice(0, 200) });
   if (error) {
      if (!isMissingFn(error)) console.warn('income check people', error.message);
      return [];
   }
   return data;
}

export async function fetchIncomeChecks(): Promise<IncomeCheckRow[]> {
   const { data, error } = await rpc('admin_income_checks', { p_status: null, p_limit: 200 });
   if (error) throw fail(error);
   const rows = Array.isArray(data) ? (data as RawListRow[]) : [];
   const ids = rows.map((r) => (typeof r.id === 'string' ? r.id : '')).filter(Boolean);
   return toListRows(rows, await people(ids));
}

export async function fetchIncomeCheck(id: string): Promise<IncomeCheckDetail | null> {
   const { data, error } = await rpc('admin_income_check', { p_id: id });
   if (error) throw fail(error);
   if (!data) return null;
   return toDetail(data, await people([id]));
}

export async function fetchUserIncomeChecks(userId: string): Promise<{ rows: RawListRow[]; missing: boolean }> {
   const { data, error } = await rpc('admin_income_checks_for_user', { p_user: userId });
   if (error) {
      if (isMissingFn(error)) return { rows: [], missing: true };
      throw fail(error);
   }
   return { rows: Array.isArray(data) ? (data as RawListRow[]) : [], missing: false };
}

/** A 10-minute link to one income-questions upload (private pre-screenings bucket; admins can read it). */
export async function intakeFileUrl(path: string): Promise<string> {
   const { data, error } = await getSupabaseBrowserClient().storage.from('pre-screenings').createSignedUrl(await openPdfCopy('pre-screenings', path), 600);
   if (error || !data?.signedUrl) throw error ?? new Error('No link');
   return data.signedUrl;
}
