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
- PlayZone

Anything like these counts too: a casino, betting, e-sabong, bingo, lotto, slots, color game or e-games site,
or the company behind one. Spelling and spacing don't matter ("BINGO PLUS", "bingoplus", "GameZone").

The full list the checks use is longer (about 70 names). It lives in two places that must stay the same:

- the team's list: `telegram_bot_settings.gambling_merchants` (a JSON list; a change is live at once, no deploy)
- the built-in list: `GAMBLING_SEED` in `supabase/functions/_shared/intakeInterviewSignals.ts` and its copy
  `src/lib/intake/interviewSignals.ts` (always added to the team's list)

## Where the names are checked

| Where                 | What is read                                                                        | File                                                |
| --------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------- |
| Pre-screening         | every line of the e-wallet / bank history (PDF text, and an AI read of screenshots) | `_shared/statementGambling.ts`                      |
| Proof of income       | every row of the document                                                           | `_shared/incomeDocs.ts` (`gamblingFlag`)            |
| Apps screen recording | app names on the phone                                                              | `_shared/appsRead.ts`                               |
| Income interview      | the history lines the borrower sends                                                | `_shared/intakeInterviewSignals.ts` (`bettingRead`) |
| Free-time questions   | what they say they do and earn from                                                 | `_shared/freetimeGambling.ts`                       |

## What a find does

- The card for the team gets a 🎰 line with the names and how many lines.
- It is a red flag: the AI never approves that borrower by itself.
- **The team rejects.** The reject itself is done by a person today; the checks do not reject by themselves.

## Not gambling

Game top-ups (Mobile Legends, Codashop, Steam, Garena) are gaming, not gambling. They are counted apart and
are not a reason to reject.

## Adding a name

1. Add it to `gambling_merchants` in `telegram_bot_settings` (live at once).
2. Add it to `GAMBLING_SEED` in both files above, with a test line, so a reset list still has it.
3. Add the name to this page.
