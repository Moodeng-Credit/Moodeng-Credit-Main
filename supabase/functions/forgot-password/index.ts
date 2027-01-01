import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

import { sendEmail } from '../_shared/email.ts'
import { askForSigninLink, openLinkDeps, openSigninLink } from '../_shared/messengerSignin.ts'

// Two jobs (the project is at Supabase's edge-function limit, so related account-recovery work
// shares this function):
//   * { email }                        — legacy password-reset mail.
//   * { action: 'guest_code', email }  — a guest account (email-first sign-up in Facebook's browser)
//     is waiting on this email: mail an 8-digit code that signs into THAT account (the app checks it
//     with verifyOtp type 'email_change'), instead of the app creating a second, empty account.
//     Answers { guest: false } when no guest is waiting, so the app sends its normal sign-in code.
//   * { action: 'messenger_signin', phone }        — an account whose only way in is a text code asks
//     for a sign-in link in its Messenger chat. Always answers { ok: true }, account or not.
//   * { action: 'messenger_signin_open', token }   — that link was opened: one use, 10 minutes; answers
//     the session. Both: _shared/messengerSignin.ts, switch telegram_bot_settings.messenger_signin.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

// Same length as Supabase's email codes here (the app's code box expects 8 digits).
const newCode = () => {
  const n = new Uint32Array(1)
  crypto.getRandomValues(n)
  return String(n[0] % 100_000_000).padStart(8, '0')
}

const guestCodeEmail = (code: string) => ({
  subject: `Your Moodeng code: ${code}`,
  text: [
    'Here is your code to get back into your Moodeng account:',
    '',
    code,
    '',
    'Type it in the Moodeng app. It works for 1 hour.',
    "Didn't ask for it? You can ignore this email.",
  ].join('\n'),
  html: `<div style="font-family:Arial,sans-serif;font-size:16px;color:#2d1b4e">
<p>Here is your code to get back into your Moodeng account:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>
<p>Type it in the Moodeng app. It works for 1 hour.</p>
<p style="color:#6b5b86">Didn't ask for it? You can ignore this email.</p>
</div>`,
})

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { email, action, phone, token } = await req.json()

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    if (action === 'messenger_signin') {
      // The same answer for every number: nobody learns here whether a number has an account. A link
      // that can go at once is sent after the answer, so the answer takes the same time either way.
      const asked = await askForSigninLink(supabase, typeof phone === 'string' ? phone.slice(0, 40) : '')
      if (asked.sendNow) {
        const sending = asked.sendNow().then(
          (outcome) => console.log(`[messenger-signin] link at once: ${outcome}`),
          (err) => console.error('[messenger-signin] link at once failed', err instanceof Error ? err.message : err)
        )
        const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime
        if (rt?.waitUntil) rt.waitUntil(sending)
        else await sending
      } else {
        console.log(`[messenger-signin] ask: ${asked.reason}`)
      }
      return json({ ok: true })
    }

    if (action === 'messenger_signin_open') {
      const opened = await openSigninLink(token, openLinkDeps(supabase))
      console.log(`[messenger-signin] open: ${opened.ok ? 'signed in' : opened.reason}`)
      return opened.ok ? json({ ok: true, session: opened.session }) : json({ ok: false, reason: opened.reason })
    }

    if (!email || typeof email !== 'string') {
      return json({ error: 'Email is required' }, 400)
    }

    if (action === 'guest_code') {
      const address = email.trim().toLowerCase()
      const code = newCode()
      const { data, error } = await supabase.rpc('set_guest_email_code', { p_email: address, p_code: code })
      if (error) {
        console.error('forgot-password guest_code: rpc failed', error.message)
        return json({ error: 'lookup_failed' }, 500)
      }
      const result = (data ?? {}) as { user_id?: string | null; throttled?: boolean }
      if (!result.user_id) return json({ guest: false })
      // A code went out under a minute ago and is still the live one: don't replace it.
      if (result.throttled) return json({ guest: true, throttled: true })
      const mail = guestCodeEmail(code)
      await sendEmail(address, mail.subject, mail.text, mail.html)
      return json({ guest: true })
    }

    const redirectUrl = Deno.env.get('FORGOT_PASSWORD_REDIRECT_URL')

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: redirectUrl
    })

    if (resetError) {
      return json({ error: resetError.message }, 400)
    }

    return json({ message: 'Password reset email sent. Please check your inbox.' })
  } catch (error) {
    return json({ error: 'Internal server error', details: error instanceof Error ? error.message : String(error) }, 500)
  }
})
