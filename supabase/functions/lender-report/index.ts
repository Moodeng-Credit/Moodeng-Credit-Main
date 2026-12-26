// The lender's report (moodeng.app/creditline and /repaidcreditline): password in, report out. The check itself is
// credit_line_lender_report_server in the database, which only the service key can call. It counts wrong tries per
// address and answers 'wrong_password', 'locked' or the report.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { handleLenderReport } from './lib.ts';

const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
   auth: { persistSession: false }
});

serve(async (req) => {
   try {
      return await handleLenderReport(req, (args) => svc.rpc('credit_line_lender_report_server', args));
   } catch (err) {
      console.error('lender-report failed:', err instanceof Error ? err.message : 'unknown');
      return new Response(JSON.stringify({ error: 'failed' }), { status: 500, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' } });
   }
});
