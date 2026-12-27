import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Users → Manage: this person gave money to a scammer (20261227163100_scammed_people.sql). All their loans are
// then left out of "Are people paying us back?" on Home, the paid ones too. Nothing else changes: not their loans, their
// reminders or the overdue counts. People in the Mahjid program are left out already, so they have no box here.

async function readMark(userId: string): Promise<boolean> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('borrower_categories' as never)
      .select('user_id')
      .eq('user_id', userId)
      .eq('category', 'scammed');
   if (error) throw error;
   return (data ?? []).length > 0;
}

export default function ScammedMark({ userId }: { userId: string }) {
   const [on, setOn] = useState<boolean | null>(null);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState('');

   useEffect(() => {
      let live = true;
      readMark(userId).then(
         (is) => live && setOn(is),
         () => live && setFailed('Could not read this mark. Reload the page to try again.')
      );
      return () => {
         live = false;
      };
   }, [userId]);

   const save = async (next: boolean) => {
      setBusy(true);
      setFailed('');
      const { error } = await getSupabaseBrowserClient().rpc('admin_set_scammed' as never, { p_user: userId, p_on: next } as never);
      if (error) setFailed('Not saved. Try again.');
      else setOn(next);
      setBusy(false);
   };

   return (
      <section className="bento-mg-part" data-testid="manage-scammed">
         <h4>Got scammed</h4>
         <label>
            <input
               checked={on === true}
               disabled={on === null || busy}
               onChange={(event) => void save(event.target.checked)}
               type="checkbox"
            />{' '}
            They gave money to a scammer
         </label>
         <p>Leaves all their loans out of “Are people paying us back?” on Home. Nothing changes for them.</p>
         {failed ? <p role="alert">{failed}</p> : null}
      </section>
   );
}
