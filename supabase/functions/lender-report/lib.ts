export const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

export type ReportCheck = (args: { p_password: string; p_ip: string | null }) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

// Only the password and the address go to the check: nothing else in the request can change how it runs, so a visitor
// cannot make it fail after the try was counted. The gateway sets the first x-forwarded-for entry itself and ignores
// one sent by the client.
export async function handleLenderReport(req: Request, check: ReportCheck): Promise<Response> {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'failed' }, 405);

   const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
   const password = body?.password;
   if (typeof password !== 'string' || !password.trim() || password.length > 200) return json({ error: 'wrong_password' });

   const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null;
   const { data, error } = await check({ p_password: password, p_ip: ip });
   if (error || !data) {
      console.error('lender-report: check failed', error?.message ?? 'empty answer');
      return json({ error: 'failed' }, 500);
   }
   return json(data);
}
