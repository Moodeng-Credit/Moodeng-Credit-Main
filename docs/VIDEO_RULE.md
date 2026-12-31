# We need the video

George, 2026-12-22: "think of all the excuses that would stop it from happening and tell them you need it and add that as a rule."

**The rule: a reason not to record never replaces the video.** There is no skip. Every reason gets one answer: we need it, and here is the one thing you can do instead.

It applies in the three places that ask for a required video:

1. the sign-up intro (`src/app/screen/page.tsx`)
2. the income interview, including "Show us where you earn" (`src/app/screen/intake/interviewCards/cards.tsx`)
3. the video questions on a loan request (`src/views/dashboard/components/VideoAnswersStep.tsx`)

| Reason | What we tell them |
| --- | --- |
| Not at work now | Show your uniform, ID badge, tools, or the app where your pay arrives |
| Phones aren't allowed at work | Don't film there. At home, show your company ID or uniform and say where you work |
| Works online, or nothing to show | Show the screen you work on, a chat about work, or the app where money comes in |
| Noisy, or people around | Go outside or to a quiet corner, phone close |
| Camera or mic doesn't work | Close other apps, tap Allow, use the other camera. If a video of theirs came through: "It worked for your last video" |
| Shy | Talk like to a friend. For "Show us": your face doesn't need to be in it |
| Already sent a video | This is a different question |
| No signal, low battery, no time | What you sent is saved, come back. We can't go on without it |

- The words, the list and the check for an excuse typed as if it were the answer: `src/lib/videoExcuses.ts`. A typed excuse (sign-up intro, interview) is sent back twice. The third send goes through, because our guess can be wrong.
- A camera that really fails still has the ways that were there before (camera app, Chrome, typing) in the sign-up intro and the interview. The video questions on a loan request have no typing since 2026-12-31: every failure gets a card with the one thing to do, and every way out is a video (`src/lib/videoFaults.ts`).
- In the interview's lowest income group, no video that shows where they earn = never an automatic yes: a person asks for it (`NO_SHOW_VIDEO` in `interviewDecide.ts`). It is not a rejection.
- Never tell a borrower that they are lying.
- PostHog: `prescreen_step` with step `interview:video_excuse` or `video_excuse`, and `video_question_excuse`, each with the reason and `how` (tapped or typed).
