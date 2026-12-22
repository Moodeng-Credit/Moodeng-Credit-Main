import { type FollowUpContract, parseFollowUpContract } from '@/lib/followUpBoard';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Kept apart from pesoRepay.ts so the borrower's Repay screen doesn't load the follow-up board code.

/** The add-on she signs before she may take pesos. Null while no text was added (nothing shows). */
export async function fetchPesoOffer(): Promise<FollowUpContract | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_peso_offer' as never);
   return error ? null : parseFollowUpContract(data);
}

export async function signPesoOffer(offer: FollowUpContract, name: string): Promise<void> {
   const { data, error } = await getSupabaseBrowserClient().rpc(
      'sign_peso_offer' as never,
      {
         p_version: offer.version,
         p_sha256: offer.sha256 ?? '',
         p_name: name,
         p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 400) : null
      } as never
   );
   if (error) throw error;
   if (!parseFollowUpContract(data)?.signed) throw new Error('Not signed');
}

// Made-up data for /follow-up-preview?pesos=offer (dev only).
export const PESO_SAMPLE_OFFER: FollowUpContract = {
   version: 1,
   title: 'Sample: taking peso payments',
   body: [
      'This is a made-up text for the preview. The real one is added by hand and is not in the repository.',
      '## 1. What you do',
      'A borrower sends pesos to your GCash or bank. You send the same amount in USDC to their loan wallet.',
      '## 2. The rules',
      '- Send the USDC within 24 hours.\n- Never ask for a PIN or a one-time code.\n- You can stop any time.'
   ].join('\n\n'),
   sha256: 'sample',
   company_signer: 'Sample Person, for Sample Company',
   signed: false,
   signed_name: null,
   signed_at: null
};
