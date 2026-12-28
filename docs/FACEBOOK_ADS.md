# Facebook ads: what one person costs, from the ad to the loan paid back

Admin → All tools → Facebook ads (`/admin/ads`), and one small card on Home.

## What it answers

- What did the ads cost, per day and in all.
- What does one person cost at every step: new account, Messenger, finished sign-up, approved, asked for a loan, got a loan, paid it back.
- Where do most people stop, and how many of them can we still write to.
- Which ages, places, phones and which ads bring people, and how far those people get.

## Why a cost has two numbers

An account carries our ad tag (`users.signup_campaign`, source `fb` or `ig`) only when the link kept it. Some people lose it on the way.

- **Only with our ad tag** misses people, so its cost is too high.
- **All new accounts** also counts people who came without an ad, so its cost is too low.

The true cost is in between. The page shows both and never picks one in silence.

## Where the numbers come from

| Number                                                  | From                                                             |
| ------------------------------------------------------- | ---------------------------------------------------------------- |
| Spend, shown, clicks, opened, Meta's sign-ups and chats | Meta, saved in `ad_days` and `ad_items`                          |
| Everything from "New account" on                        | our own tables, read fresh each time by `app_private.ads_report` |

A person is counted on the day the account was made. Later steps count for that same person, whenever they happen, so new days still get better with time. Team and test accounts are left out.

Meta gives no sign-ups per place. The page then says nothing for that number, never 0.

## The parts

| Part                                                                                               | Where                                                 |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Reads Meta every hour (minute 52), or when an admin presses "Look again" (at most every 5 minutes) | `supabase/functions/meta-ads`, `_shared/metaAds.ts`   |
| Tables, saving, the report, the hourly job                                                         | `supabase/migrations/20261229000000_facebook_ads.sql` |
| Costs and shares (pure rules, with tests)                                                          | `src/app/admin/ads/adsModel.ts`                       |
| The page and the Home card                                                                         | `src/app/admin/ads/`, `src/app/admin/bento/ads.css`   |
| The icons                                                                                          | `public/icons/bento/ads-*.webp`                       |

## Settings

- `META_ADS_TOKEN`: Edge Function secret, a token that can only read ads (`ads_read`). It is never shown, saved or logged. Meta's own error messages can contain it, so only our own words are shown.
- `telegram_bot_settings.meta_ads_account`: which ad account to read (`act_…`). Without it the reader does nothing.

## Rules to keep

- Always call Meta with a version in the address.
- Meta corrects its numbers for some days, so every read takes the last 10 days again.
- A cost with nobody in it is "–", never 0.
- The age and gender lists are for learning which ad speaks to whom. They are not for keeping people out of loan ads.
