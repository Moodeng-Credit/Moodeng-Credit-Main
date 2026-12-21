import { isPlaceholderEmail, PlaceholderEmailError } from './placeholderEmail.ts';

export const sendEmail = async (
   recipientEmail: string,
   subject: string,
   message: string,
   html?: string,
   cc?: string | string[],
   // Extra MIME headers, e.g. List-Unsubscribe on campaign emails.
   headers?: Record<string, string>,
   // Files, base64 (e.g. a calendar invite).
   attachments?: Array<{ filename: string; content: string; content_type?: string }>
) => {
   const resendApiKey = Deno.env.get('RESEND_API_KEY');
   const configuredFrom = Deno.env.get('RESEND_FROM')?.trim() || 'support@moodeng.app';
   // A bare address shows up in the inbox as "support", which reads like a bot. Give it a sender name.
   const resendFrom = configuredFrom.includes('<') ? configuredFrom : `Moodeng Credit <${configuredFrom}>`;

   if (!resendApiKey) {
      throw new Error('Missing RESEND_API_KEY environment variable');
   }

   // Telegram/LINE/phone accounts have a made-up address nobody reads. Callers catch this like any
   // failed send, so nothing is counted as delivered and their other channels still go out.
   if (isPlaceholderEmail(recipientEmail)) {
      throw new PlaceholderEmailError();
   }

   const ccList = cc ? (Array.isArray(cc) ? cc : [cc]).filter((addr) => addr?.trim() && !isPlaceholderEmail(addr)) : [];

   const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
         'Content-Type': 'application/json',
         Authorization: `Bearer ${resendApiKey}`
      },
      body: JSON.stringify({
         from: resendFrom,
         to: [recipientEmail],
         // Replies reach the team even if RESEND_FROM is ever a no-reply address.
         reply_to: 'support@moodeng.app',
         subject: subject,
         text: message,
         ...(html ? { html } : {}),
         ...(ccList.length ? { cc: ccList } : {}),
         ...(headers && Object.keys(headers).length ? { headers } : {}),
         ...(attachments?.length ? { attachments } : {})
      })
   });

   if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to send email via Resend: ${errorText}`);
   }

   return await response.json();
};
