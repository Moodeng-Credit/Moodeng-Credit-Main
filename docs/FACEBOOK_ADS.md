# Facebook ads: what one person costs, from the ad to the loan paid back

Admin → All tools → Facebook ads (`/admin/ads`), and one small card on Home.

## What it answers

- What did the ads cost, per day and in all.
- **What does one funded person cost**, and where did each funded person come from.
- What does one person cost at every step: new account, Messenger, finished sign-up, booked an interview, had the interview, approved, asked for a loan, got a loan, paid it back.
- What does the daily budget get us at each step, in a day, a week or a month.
- What did the ad look like: point at its name (on a phone: tap it) and the poster with its text shows.
- Where do most people stop, and how many of them can we still write to.
- Which ages, places, phones and which ads bring people, and how far those people get.

## The cost of one

Everything spent, divided by the people who got there. "Which people" has three answers, and a switch on the page:

| Switch          | Who is counted                                                                                                                                                                                                             | The cost                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| From Facebook   | Facebook, Instagram or Messenger sent them: our ad tag, or the site they came from says so. **The page and the Home card start here**, unless nobody knows where a funded person came from: then they start with Everyone. | A little too low: normal posts count too. |
| Everyone        | Every new account of those days.                                                                                                                                                                                           | Too low.                                  |
| With our ad tag | The account carries our ad tag, so it was surely the ad.                                                                                                                                                                   | Too high while tags are missing.          |

The list "Who got a loan" says it for each person: Our ad, Facebook without our ad tag, somewhere else, or not known. Without the tag the page never says the ad brought them, only that it is likely.

## How we know where someone came from

- The ad's link carries `utm_source=fb` and the campaign. The first page they open keeps it (`md_first_touch`), and the new account saves it once (`record_signup_source`: `signup_source`, `signup_campaign`, `signup_referrer`).
- Until 2026-12-29 the tag got lost in two places: the home page on a phone cleaned its own address, and the "Open in Chrome" button did not hand the tag on. Both keep it now, together with `rf`, the site they really came from.
- A new landing page, redirect or "open in" button must hand on `src`, `utm_*`, `campaign`, `fbclid` and `rf`, else the cost per funded person gets worse without anyone seeing why.

## Where the numbers come from

| Number                                                         | From                                                                              |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Spend, shown, clicks, opened, Meta's sign-ups and chats        | Meta, saved in `ad_days` and `ad_items`                                           |
| How many different people saw the ads, the poster and its text | Meta, saved in `ad_read_state`, `ad_items` and the private bucket `spend-posters` |
| Interviews booked, held, missed                                | our own calls: booked = they ever had a time, held = the call says "attended"     |
| Everything from "New account" on                               | our own tables, read fresh each time by `app_private.ads_report`                  |

A person is counted on the day the account was made. Later steps count for that same person, whenever they happen, so new days still get better with time. Team and test accounts are left out.

Meta gives no sign-ups per place. The page then says nothing for that number, never 0.

## Time of day

At which hour do the people come who get our yes? Six parts of the day, each with how many people came, how many got our yes, and how far they got. Under it the same hour by hour.

- The hour is when they **first opened our site**, in Philippine time, from the first-visit cookie (`md_first_touch`). Where there is none: the time the account was made.
- It follows the two switches on top: which days, and who counts as a new account. A person belongs to the day the account was made, like everywhere on the page.
- A **mark** is a day on which we changed when the ads run ("Ads start at 6 pm, not at midnight"). When it lies inside the chosen days, with people on both sides, the page compares the people since that day with the people before it. Only the newest mark counts. New people had less time to get our yes, so the first days after a mark look worse than they are.
- The marks are in the setting `spend_clock_marks` in `telegram_bot_settings`: a JSON list of `{day, words}`, oldest first, for now changed by hand. The page puts ", since" and the day behind the words.
- The rules are in `src/app/admin/ads/spendClockModel.ts`, with tests.

## The Discord channel

One post a day in our Discord channel for the ads. The first read of Meta on a day posts it, without a sound; every later read that day edits the same post. So it changes every hour, and the channel keeps one post for each day.

- In it: today (spent, new accounts, cost of one), everything since the ads began, each campaign with its ads, today's people by the hour they first opened our site, and the newest mark.
- The numbers are the page's own, from the database function `spend_post_data`. "Meta" is what Meta counted, "Ours" is who made an account with us.
- "Ours" for one campaign needs our ad tag on the account (`utm_campaign`). Someone without the tag counts in the totals, but in no campaign.
- The secret `DISCORD_FACEBOOK_ADS_WEBHOOK_URL` says which channel. Without it nothing is posted, and it never goes to the team channel instead.
- The post is remembered in `admin_message_refs` as kind `spend_day`, with the day as `ref_id`. Deleted by hand = the next read posts a new one.
- A post that fails never stops the read of Meta. The answer of `meta-ads` says how it went in `post`: `posted`, `edited`, `off`, `failed` or `late`.
- The words are in `_shared/spendPost.ts`, the posting in `_shared/spendPostRun.ts`, both with tests.

## The parts

| Part                                                                                               | Where                                                                                                 |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Reads Meta every hour (minute 52), or when an admin presses "Look again" (at most every 5 minutes) | `supabase/functions/meta-ads`, `_shared/metaAds.ts`                                                   |
| Tables, saving, the report, the hourly job                                                         | `supabase/migrations/20261229000000_facebook_ads.sql`, `20261229013000_ads_interviews_and_poster.sql` |
| Costs and shares (pure rules, with tests)                                                          | `src/app/admin/ads/spendModel.ts`                                                                     |
| The page and the Home card                                                                         | `src/app/admin/ads/`, `src/app/admin/bento/spend.css`                                                 |
| The icons                                                                                          | `public/icons/bento/spend-*.webp`                                                                     |

## Settings

- `META_ADS_TOKEN`: Edge Function secret, a token that can only read ads (`ads_read`). It is never shown, saved or logged. Meta's own error messages can contain it, so only our own words are shown.
- `DISCORD_FACEBOOK_ADS_WEBHOOK_URL`: Edge Function secret, the webhook of the Discord channel. Not set = no post.
- `telegram_bot_settings.meta_ads_account`: which ad account to read (`act_…`). Without it the reader does nothing.

## Rules to keep

- Always call Meta with a version in the address.
- Meta corrects its numbers for some days, so every read takes the last 10 days again.
- A cost with nobody in it is "–", never 0.
- The age and gender lists are for learning which ad speaks to whom. They are not for keeping people out of loan ads.
- No class, id or picture name may contain "ads-", "facebook", "promo", "banner" or "sponsor": an ad blocker hides it. Everything is called `spend-`.
- Fewer than five people at a step: the page says "Too few to trust".
