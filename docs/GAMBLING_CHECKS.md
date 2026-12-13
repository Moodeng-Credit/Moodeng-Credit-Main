# Gambling checks

Rule (George, 2026-12-13): **if a borrower has any of these names in their money history, reject.**
No gambling is one of the three borrower musts.

## Names to look for

From George, 2026-12-13:

- NuStar
- ArionPlay
- Solaire Online
- Game Zone
- Bingo Plus
- OK Bet
- Gamemaster
- Play Zone
- PT Gaming
- Playtime
- Playmate

Anything like these counts too: a casino, betting, e-sabong, bingo, lotto, slots, color game or e-games site,
or the company behind one. Spelling and spacing don't matter ("BINGO PLUS", "bingoplus", "GameZone").

The full list the checks use is longer. It is made of two parts, added together:

- the team's list: `telegram_bot_settings.gambling_merchants` (a JSON list; a change is live at once, no deploy)
- the built-in list: `GAMBLING_SEED` in `supabase/functions/_shared/intakeInterviewSignals.ts` and its copy
  `src/lib/intake/interviewSignals.ts` (the two copies must be the same; a change needs a deploy)

## Where the names are checked

| Where                 | What is read                                                                        | File                                                |
| --------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------- |
| Pre-screening         | every line of the e-wallet / bank history (PDF text, and an AI read of screenshots) | `_shared/statementGambling.ts`                      |
| Proof of income       | every row of the document                                                           | `_shared/incomeDocs.ts` (`gamblingFlag`)            |
| Apps screen recording | app names on the phone                                                              | `_shared/appsRead.ts`                               |
| Income interview      | the history lines the borrower sends                                                | `_shared/intakeInterviewSignals.ts` (`bettingRead`) |
| Free-time questions   | what they say they do and earn from                                                 | `_shared/freetimeGambling.ts`                       |

## What a find does

- Pre-screening and proof of income: the team's card gets a 🎰 line with the names and how many lines. It is a
  red flag, so the AI never approves that borrower by itself.
- Apps screen recording: the app is listed under betting for the team (games are listed apart).
- Income interview: betting is totalled, and the borrower is held when it is above one fifth of proven income
  or on 8 or more days in 30.
- **The team rejects.** The reject itself is done by a person today; the checks do not reject by themselves.

## Known side effects

- Names match whatever the spacing, so "Game Master" or "Play Mate" as two words count too.
- NuStar is also a hotel and mall in Cebu. A payment there shows up as a find.
  Look at the line before rejecting.

## Not gambling

Game top-ups (Mobile Legends, Codashop, Steam, Garena) are gaming, not gambling. They are counted apart and
are not a reason to reject.

## Not on the list

- PINDUODUO: a shopping app, not gambling. Taken off on 2026-12-13.

## Adding a name

1. Add it to `gambling_merchants` in `telegram_bot_settings` (live at once).
2. Add it to `GAMBLING_SEED` in both files above, with a test line, so a reset list still has it.
3. Add the name to this page.
