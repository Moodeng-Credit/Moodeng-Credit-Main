# Credit ladder wording: where the old ladder is still written

Swept on 2026-11-14 against `staging` at `e21a00208`. Line numbers are from that commit.

## Assumptions (confirm before starting)

- **New ladder:** $15, $25, $35, $45 … (+$10 per level). Old ladder: $15 → $20 → $40 → $60 → $80 → $100 → $120 → $140.
- **No top limit is named anywhere.** There is a cap in the code, but borrower text never states a number.
- **Nobody's limit is moved.** People at $20, $40 … keep it; their next level is the first new amount above it ($20 → $25).
- **One sentence replaces every written-out ladder:**
  - EN: "You start at $15. Each full-limit loan you repay adds $10."
  - Translate once per language and reuse it.

## Rules for the implementer

1. Do not write the new amounts out as a list. Use the one sentence.
2. Remove every "current maximum", "up to $140" and "Level 8".
3. Translations are looked up by the exact English sentence. When an English sentence changes, update its entry in every `src/i18n/coverage/*` file in the same commit, or that sentence falls back to English.
4. Do not hand-edit `supabase/functions/support-chat/knowledge.ts` or `knowledge.md`. Fix the sources, then run `tools/build-support-knowledge.mjs`.
5. Leave example loans alone ("a $20 loan is still $20 when you repay"). $20 is still a valid loan amount.

---

## A. Must change: the ladder is stated as a rule

### A1. Help and support data (each file holds 5 languages inline: EN, FIL, ID, TH, VI)

| File | Lines | What is there |
|---|---|---|
| `src/views/support/data/faqs.ts` | 36, 81, 94 (EN) · 127, 172, 185 (FIL) · 218, 263, 276 (ID) · 309, 354, 367 (TH) · 400, 445, 458 (VI) | Full ladder twice, "current maximum", and the worked example "$15 → limit moves up to $20 → unlock $40" |
| `src/views/support/data/guides.ts` | 54, 95 (EN) · 280, 318 (FIL) · 484, 522 (ID) · 670, 708 (TH) · 853, 891 (VI) | Full ladder; "(e.g., advancing from $15 → $20)" |
| `src/views/account/data/accountFaqs.ts` | 74, 76 (EN) · 186, 188 (FIL) · 297, 299 (ID) · 408, 410 (TH) · 519, 521 (VI) | "If your limit is $20 and you only borrow $15" (fine, keep) and the full ladder with "current maximum" (change) |
| `src/views/help/helpTopics.ts` | 514–515, 587, 590–591, 607, 613 | "anywhere from $15 to $140", subtitle "$15 up to $140, step by step", full ladder in EN and FIL |

### A2. Pages with their own level tables

| File | Lines | What is there |
|---|---|---|
| `src/views/support/HowCreditLevelsWork.tsx` | 15, 22–28, 52, 113 | Page description, Level 2–8 table, "Limits step up …", FAQ answer |
| same file | 128, 152, 166, 172 | Quiz: "How long to reach the $60 level?", "You jump to $40", "skip from $15 straight to $60?" |
| same file | 467, 484, 499, 586–588 | Mock screenshot hint "$15 → $20 → $40 → $60", "$20" labels, bar chart with L2 $20 / L3 $40 / L4 $60 |
| `src/views/creditLevelingGuide/CreditLevelingGuide.tsx` | 9, 13–19, 33, 77 | Level 2–8 rows incl. "$140 Current maximum", "Can unlock $20", page description "from $15 up to $140" |
| `src/views/user-profile/UserProfile.tsx` | 1799–1804 | Levels sheet: amounts 15 / 20 / 40 / 60 typed in with stars. No `$` sign, so a `$20` search misses it |
| same file | 2185 | "Example: borrowing the full $20 limit to unlock the $40 level." |
| `src/views/support/WhyUsdc.tsx` | 152 | Link blurb "limit grows $15 → $20 → $40 → $60" |
| `src/views/dashboard-v2/sampleStates.ts` | 101, 158 | Demo hints "$20 full-limit loan unlocks LV.3", "$40 … unlocks LV.3" |

### A3. Points text (wording and a rule)

| File | Lines | What is there |
|---|---|---|
| `src/shared/points.ts` | 152 | "On-time repayment of a $15, $20, $40 … $140 loan = +30" → say "a full-limit loan" |
| same file | 175–176 | "Reach Credit Level 3": "$40 or higher". On the new ladder Level 3 is $35. The rule itself is in `supabase/functions/_shared/trustPointRewards.ts` (`creditLimit >= 40`) and must change with the text |

### A4. Landing site (static HTML, not covered by the app's translations)

| File | Lines | What is there |
|---|---|---|
| `public/landing/credit-levels.html` | 155, 234, 262–264 | "unlock up to $20", "Can unlock $20", Level 2/3/4 list ($20, $40, $60) |
| `public/landing/credit-levels.js` | 24 | "$20 unlocked" |
| `public/landing/index.html` | 595, 597, 692, 693 | Ladder strip "$20 More history" / "$60+ Longer record" (appears twice) |
| `public/landing/old-mobile.html` | 18 hits | Old ladder throughout, incl. the `aria-label`. Check whether the page is still linked before editing |

### A5. Support AI sources

| File | Lines | What is there |
|---|---|---|
| `tools/support-knowledge/site-map.md` | 55, 64 | "Level 1 = $15 → Level 2 = $20 → Level 3 = $40 → Level 4 = $60" |
| `tools/support-knowledge/troubleshooting.md` | 147 | "from $15 to $140" |
| same file | 124 | "+$5 to your starting credit limit" (referral boost; already removed by PR #1475, check it lands) |
| `supabase/functions/support-chat/knowledge.md` / `.ts` | generated | Rebuild after the sources above and A1 are fixed, then redeploy `support-chat` |

---

## B. Missed in the earlier outline

These are the areas the first outline did not list.

1. **Per-amount translation entries.** The app builds sentences from the borrower's real limit, and the translation files hold one entry per old amount. New amounts have no entry, so Filipino, Indonesian, Thai and Vietnamese readers will see English for them. Templates found (in `filG.ts`; the same exist in `idG.ts`, `thG.ts`, `viG.ts`, `viE.ts`, `thB.ts`, `idB.ts`, `viB.ts`):
   - "Repay on time to reach Level N — up to $X."
   - "That's above your current limit of $X."
   - "Pandesal points earned · up to $X"
   - "Up to $X"
   - "Fully repay $X total on time to unlock this level"
   - "Repay your $X loan on time"
   
   Add entries for $25, $35 … up to the cap, and for the level numbers that go past 8. Keep the old $20/$40/… entries: people who stay on those limits still see them.

   Ladder lines per file: `thG` 31, `idG` 30, `filG` 28, `thB` 21, `viE` 13, `idB` 13, `viG` 10, `viB` 10, and 4 or fewer in `viC`, `viA`, `thA`, `idD`, `idC`, `filC`, `filB`, `filA`, `thC`.

2. **Three more languages inside the FAQ and guide files.** `faqs.ts`, `guides.ts` and `accountFaqs.ts` carry Indonesian, Thai and Vietnamese inline, not only English and Filipino (see A1).

3. **The quiz and the drawn chart in `HowCreditLevelsWork.tsx`** (lines 128–172 and 467–588). These are separate from the level table at the top.

4. **`UserProfile.tsx:2185`** example sentence, and the levels sheet at 1799 that has no `$` sign.

5. **`helpTopics.ts:514`** "anywhere from $15 to $140" inside an unrelated answer about having two loans.

6. **`screenTranslations.ts`** lines 561, 590, 592, 603: Filipino entries for "Borrow $20 and repay funded terms on time", "Can unlock $20" and the "$15 loan can unlock $20" explainer.

7. **`filLanding.ts`** lines 28–35: "Your Credit Limit Grows with Every $20 You Borrow and Repay!", "Borrow + Repay Original $20 to unlock $40", "If I borrow $35 instead of $40 can I unlock $60?". No English source for these exists in `src/` any more, so they look like leftovers. Confirm and delete.

---

## C. Leave as it is

- **Example loans:** `WhyUsdc.tsx` 26 and 114, `faqs.ts` 50, `guides.ts` 204, `accountFaqs.ts` 23, `blogPosts.ts` 473–543, `public/landing/for-lenders.html` 234 and 280, `public/landing/index.html` 269–297 ("Helped with $20 / $40 / $60+") and the "$15 → $18" deal example.
- **"Repay $100 total"** milestone (`points.ts` 165–168, `dashboardHelpers.ts` 264–269, `dashboardV2Model.ts` 121). It is a points milestone, not a level.
- **Booking bot** (`supabase/functions/_shared/bookingBot.ts` 303): says "$15" and "grows step by step" only.
- **Team-only text:** admin screens, `social-weekly-recap` ("about $20 average"), `check-loan-input/loan-reason-guide.md` ("usually $10–$100"), `incomeDocs.ts` prompt ranges.
- **Code comments** that mention old amounts (`creditLeveling.ts` 77, `loanPricing.ts` 6, `LoanRequestModal.tsx` 1705, `UserProfile.tsx` 208). Harmless; update if touching the file.
- **`public/landing/stocks.html`**, `public/design/*`, `public/demo-b2b/*`, `prototypes/*`, `docs/*`: unrelated or internal.

## D. Cannot be found by searching the code

- **Text inside images and videos** (dashboard art, onboarding videos, social posts).
- **SendPulse flows, WhatsApp and Messenger templates.** Approved WhatsApp templates cannot be edited in place.
- **Emma's call script** and any saved replies.
- **The live proof-of-income setting** (`telegram_bot_settings.income_doc_tiers`). Wording on the loan form is built from it.

## E. Not wording, but must ship with it

These change behaviour, so do not give them to the wording pass alone:

- `src/config/creditTiers.ts`, `supabase/functions/_shared/creditAndPoints.ts` and `supabase/functions/_shared/trustPointRewards.ts`: the ladder itself and `getNextCreditTier`.
- `src/views/profile/components/tabs/useDashboardData.ts` (level card row).
- If the wording ships before the ladder code, the site will promise $25 while the server still gives $20.
