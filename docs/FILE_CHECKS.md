# Three lines on every photo and PDF

George, 2026-12-29: "for every photo now in the system, every pdf, when I tap on it, it should have 1) not AI 2) not fake
address or numbers 3) not fake due dates."

They stand above the paper in the big view (`FileViewer.tsx`) and above each file of a paper that drops down under a row
(`PaperInline.tsx`). The list "Files they sent" (`FilesSection.tsx`) names every file with a line to look at, has a "To look at"
filter, and on the call sheet the "Files" chip of the section bar gets its dot. Admins only. **They decide nothing**: no score,
limit, hold, approval or message reads them, and no borrower sees them.

| | Tick: nothing found | Look | Can't be real |
| --- | --- | --- | --- |
| **AI** | No AI stamp found | A stamp alone (photo enhancers like Remini leave one too), saved by a photo editor, or a picture with no perfectly flat part, as one drawn or redrawn by a tool is | The maker's own name in the file (ChatGPT, Midjourney) |
| **Address and numbers** | No fake address or number found | One soft "sample" sign, a GCash reference without 13 digits | A test name or employee number, an example address, "SAMPLE" printed on it, one GCash reference on two rows |
| **Dates** | No fake date found | A find on one of several files sent together | A day that does not exist, paid or issued on a day still to come |

- **A tick says what we did not find.** It never says "not AI" or "real": there is no way to prove that.
- **"Can't tell"** = looked at, not readable. A photo that came through Messenger always says it for AI, because Messenger takes the stamp out.
- **"Not checked yet"** = nobody looked. Never a tick. The checks could not be loaded = it says so, with "Try again".
- **A drawn picture:** in a real screenshot large parts are one exact colour, in a drawn one none is. A photo enhancer gives the same, so it is only ever "look", with "ask for the original". PNG, and JPEG saved at high quality (a camera photo is left alone), at most 3 pictures of a send are opened (and never more than 0.6 seconds in all), and a picture re-saved at lower quality (Messenger) no longer shows it. Code: `_shared/pictureKind.ts`; try it on real files with `scripts/picture-kind/trial.ts`. `kyc-cross-check {"picture_look_try": ["income-docs/<path>"]}` shows what it says for a saved file and how long it took, and changes nothing.
- A **due date still to come is normal** and never a find.
- The same file from another account, and papers that contradict each other, are about more than one file. They stay warnings on the paper (docs/SAMPLE_PAPERS.md) and are not in the three lines.

## The team's post

A **new** file with an AI find (look or can't be real) or any other "can't be real" find also gets one short post in the team's chat: whose file, what was found, a button to their page. Never twice for the same file, not for old files that are read again, and at most 3 posts about one person in a day. It decides nothing either. Switch `file_find_posts` in `telegram_bot_settings` (`off` stops it at once), code `_shared/fileFindPosts.ts`, every 15 minutes in `loan-weekly-digest`. Try it with `loan-weekly-digest {"event":"file_finds"}`: it only shows what it would post (with `"dry": false` it posts now).

## Where the answers come from

- **New files:** when our app reads them (`_shared/fileChecks.ts`, called in `incomeDocs.ts` and `paperChecksRun.ts`). No extra AI call: it sorts what the readers of that send found onto the file it was found on. A find that can't be put on one file is "look" on each file of that send.
- **Old files, and files our app does not read:** Claude's answers, loaded in bulk:

```sql
select public.save_file_checks('[
  {"etag": "5d41402abc4b2a76b9719d911017c592",
   "ai": {"state": "ok"},
   "numbers": {"state": "bad", "reason": "The address is an example"},
   "dates": {"state": "cannot", "reason": "Too blurry to read the dates"}}
]'::jsonb, 'claude', 1);
```

`state` = `ok`, `look`, `bad` or `cannot`; all but `ok` need a reason (400 letters at most, the team reads it as it is). Leave a
check out = not checked. Instead of `etag` a row can have `path` (and `bucket`). The answer names the files we no longer have (`no_file`).

## Rules of the table `file_checks`

- One row per file and check. A file is known by its **content** (the key storage keeps, `etag`), so one answer counts for every copy of it.
- **The worse answer stays.** A file sent again weeks later has no day "still to come" any more: that must not clean it. Only the same checker with a higher version takes its own answer back. A wrong red: `delete from file_checks where etag = '…' and kind = '…'`.
- A row goes in the night after the last copy of its file is gone (job `file-checks-gone`).
- A locked PDF also shows what was found on its copy without the password.
- A rule in the code that must take back what the app said before: raise `FILE_CHECKS_VERSION`, else its old answers stay. A rule that only finds more (the drawn picture) needs no raise: the worse answer is kept anyway, and a raise would let a re-read clean an old find.

Tests: `_shared/fileChecks.test.ts`, `_shared/fileFindPosts.test.ts`, `src/test/fileChecks.test.ts`, `supabase/tests/file_checks.test.sql`.
