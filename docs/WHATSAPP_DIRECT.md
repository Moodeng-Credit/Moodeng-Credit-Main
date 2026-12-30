# WhatsApp without SendPulse

Same business number, same WhatsApp account at Meta, same approved templates. Only what sits behind the number
changes: our own Meta app (Moodeng Messaging, the one that already serves Messenger) talks to Meta, where SendPulse
did before. SendPulse stops every bot when more than 500 people were active in a month; on 2026-12-30 that left nobody
able to confirm WhatsApp and no reminder going out.

Code: `supabase/functions/_shared/metaWhatsApp.ts` (sending, saving, set-up), `supabase/functions/whatsapp-webhook`
(what people write to us), and one question at the top of every WhatsApp helper in `_shared/sendpulse.ts`.
Database: `supabase/migrations/20261230220000_whatsapp_direct.sql`.

## The switch

`telegram_bot_settings.whatsapp_direct`:

| Value    | Sending                                         | What people write to us                          |
| -------- | ----------------------------------------------- | ------------------------------------------------ |
| `off`    | SendPulse, as before                            | not looked at                                    |
| `shadow` | SendPulse, as before                            | saved, nothing is answered                       |
| `test`   | Meta for test accounts and the test phones      | saved; answered for test accounts and test phones |
| `on`     | Meta for everyone, no WhatsApp call to SendPulse | saved and answered for everyone                  |

Test phones: `telegram_bot_settings.whatsapp_direct_test_phones`, numbers separated by commas.

Somebody who confirms while the switch covers them gets the contact id `wa:<digits>`. SendPulse never knew that
person, so they are always reached through Meta, also after the switch goes back to `off`.

## What is different from SendPulse

- **Chats are kept by us.** Meta cannot read a chat back. Every message in and out is saved in `whatsapp_messages`
  (the words too; only the service role can read the table). Admin → WhatsApp and the cash-out answers read it once
  the switch is `on`. Chats from before the switch stay on the business phone.
- **The two flows are ours.** A Moodeng code goes to `sendpulse-messenger-verify` exactly as SendPulse's flow posted
  it, then we write back "You're set!". Exactly `STOP` turns reminders off.
- **The 24-hour rule is Meta's and has not changed:** free text only within 24 hours of their last message, an
  approved template at any time.
- **The WhatsApp Business app on the phone keeps working.** What is typed there is saved as well when Meta offers
  our app the `smb_message_echoes` field.
- **Meta bills the account's own payment method.** While SendPulse is still a partner of the account that is
  SendPulse's credit line; before SendPulse is removed the account needs its own card.

## Set-up, once

1. At Meta: the WhatsApp account is shared with the business that owns our app (Business settings → WhatsApp
   accounts → the account → Assign partner, full control).
2. In that business: a system user with the app and the WhatsApp account assigned, and a token for it that never
   expires, with `whatsapp_business_messaging` and `whatsapp_business_management`.
3. The token goes into the database vault as `META_WHATSAPP_TOKEN`. Whoever makes it pastes it; it is never put in
   a chat, a file or a pull request.
4. `whatsapp-webhook` and `admin-messenger` are uploaded (`scripts/upload-function.sh`).
5. `admin-messenger` `{ "action": "wa_direct_check" }` reads the account: its numbers, templates, subscribed apps
   and the webhook. Nothing is changed.
6. `{ "action": "wa_direct_setup" }` says what it would do; with `"confirm": true` it points our app's WhatsApp
   webhook at `whatsapp-webhook`, subscribes our app to the account and saves the number's id. Nobody types a
   secret: the function reads the app secret and the verify token from the vault.
7. `{ "action": "wa_direct_test", "phone": "<digits>", "template": "<name>", "params": [...] }` sends one message
   through Meta, whatever the switch says. A template works at any time; `"text"` only inside their 24 hours.

## Which app listens (2026-12-31)

Meta accepts an app of another company as a listener on the account and then hands it no real messages (seen on
live: a real message reached SendPulse and not us). The listener must be an app of the company that owns the
WhatsApp account. That app's secret is not in our vault, so `whatsapp-webhook` trusts it by a long random key of our
own: its callback address is `…/functions/v1/whatsapp-webhook?k=<key>` and its verify token is the same key
(vault name `WHATSAPP_WEBHOOK_KEY`). The app must be published at Meta: an unpublished app gets test webhooks only.
It is subscribed to the account with one `POST /<account id>/subscribed_apps` made with a token of that app.

## Going live

1. `shadow`: write to the business number from a phone and see the row arrive in `whatsapp_messages`.
2. `test` with a test phone: send a code from a test account, see "You're set!", send `STOP`.
3. Upload every function that sends WhatsApp (`upload-function.sh --which` lists them).
4. Before `on`: SendPulse's two WhatsApp flows ("Confirm WhatsApp", "STOP") must be off or its bot paused,
   or people get two answers.
5. `on`. Watch the log lines `[wa-direct]` and `whatsapp-webhook:` and the `status` of new rows in
   `whatsapp_messages` (`failed` carries Meta's reason).

## Going back

Set the switch to `off`. SendPulse carries on for everyone it knows; people with a `wa:` id stay on Meta.
