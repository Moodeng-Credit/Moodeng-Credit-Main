# Uploading a server function

One way for everyone, people and chats: `scripts/upload-function.sh`.

## Why

Several chats change the same functions on the same evening. If a chat uploads a copy that is older than
what is live, the other chat's work is gone and nobody gets an error. That is **overwriting**.

The script **builds on top** instead: it takes what is live now and adds only your change.

## How to use it

Your change must be merged first. Take the merge commit from staging.

```bash
git fetch origin staging
scripts/upload-function.sh --change <merge commit> --which
```

That lists the functions that run a file of your change. Decide which of them your change matters for, then:

```bash
scripts/upload-function.sh --change <merge commit> --dry-run <function> <function>
scripts/upload-function.sh --change <merge commit> <function> <function>
```

On an old branch that does not have the script yet:

```bash
git show origin/staging:scripts/upload-function.sh | bash -s -- --change <merge commit> <function>
```

It always runs the newest version of the tool from staging.

## What it does, for each function

1. Downloads what is live **now**. Never an old copy, never your branch.
2. Puts **only your change** on top, file by file:
   - live has your version already: nothing to do;
   - live has the version your change was made on: your version goes in;
   - live has another version: only your lines are merged in, the rest of the file stays as it is live.
3. Adds files your change newly imports. A file taken whole from staging is marked `>`: look at it, it carries
   another chat's merged work into this function.
4. Checks types. Errors that live already has do not count; a new one stops the upload.
5. Looks again whether live moved while it worked. If it did, it starts again from the new live.
6. Uploads, downloads again, and compares every file with what it built.

It also keeps one upload at a time (a lock), stops if the login check (`verify_jwt`) would flip, keeps the copy
of live from before, and writes one line per upload to `~/.claude/moodeng-uploads/journal.tsv`.

## When it stops

**"My change does not fit on what is live"** (exit 4). Live and you changed the same lines. The script says where
live's version comes from:

- _"staging's version from before #2907, #2892"_: those merges are not live in this function, and your change
  was written on top of them. Either fix the file by hand, or, if they should go live here too, run again with
  `--with-earlier _shared/<file>`. Look at what those merges do first, and at their chats.
- _"on no staging commit (put there by hand)"_: somebody patched live by hand. `--with-earlier` is refused here,
  because staging's version would wipe the patch. Open the file in the build folder, look for `<<<<<<<`, keep
  **both** sides, then `scripts/upload-function.sh --resume <folder>`. If live already has your change in other
  words, keep the live side: the script then says there is nothing to upload.

**"live moved"** (exit 3) after `--resume`: another upload came in while you fixed the file. Run from the start.

**"LIVE IS NOT WHAT WAS BUILT"** (exit 5): two uploads at the same moment. Do not upload again by hand. Run the
script again; it starts from what is live now.

**New type errors** (exit 6): most often your change uses something from a merge that is not live in this function.

**"TOO BIG"** (exit 7). Since the Docker way (below) this stop is rare. It means one of two things, and the
message says which:

- Supabase's server refused the function (`413 ... exceeds the maximum deployment size (5 MB)`) and Docker could
  not be used on this computer. Get Docker running (`colima start`) and run the script again.
- The function is too big also when packed with Docker (20 MB). Then the function itself has to get smaller, and
  how is George's choice.

Nothing went live in both cases. Do not upload by hand.

## Big functions: packed on this computer with Docker

Supabase packs an upload on its own server (`--use-api`), and that way takes at most 5 MB. How it counts is not
written down: on 2026-12-30 `kyc-cross-check` went through with 4,602,886 bytes of source (the files the function
runs) and was refused with 4,619,214. Ten functions share one block of about 260 files and are at or near that
size, so this is not about one function.

When a function does not fit, the script lets the Supabase CLI pack it on this computer with Docker instead. That
way takes 20 MB. You do nothing different: the script prints the size, and

- over the largest size seen to pass, it packs with Docker at once;
- under it, it asks Supabase's server first, and packs with Docker when the server answers "too big".

The lock, the look whether live moved, and the read back after the upload are the same. The journal says
`ok-docker` instead of `ok`.

What the script takes care of, so nobody has to remember it:

- Docker here is `colima` (`brew install colima docker`). It is not started at login; the script starts it
  (`colima start`) when it is needed and leaves it running.
- The Supabase CLI does not find colima's Docker by itself: the script sets `DOCKER_HOST`.
- colima shows Docker only the home folder. A work folder under `/tmp` fails with "entrypoint path does not
  exist". The script copies what it uploads to `~/.claude/moodeng-uploads/docker-work/` first and removes the copy
  afterwards, so `--work` can be anywhere.

`UPLOAD_WAY=docker` or `UPLOAD_WAY=server` forces one way (default `auto`).

The 20 MB is counted on the packed function, with the outside packages it uses (PDF reader, wallet code) inside.
Measured 2026-12-30, packed and compressed: `kyc-cross-check` about 7 to 8 MB, `telegram-webhook` about 14 to
19 MB. So `telegram-webhook` has little room left also this way.

## When Supabase does not give a function back

Seen on 2026-12-30: for hours Supabase answered `500 Failed to retrieve function bundle` to every download of one
live version of `kyc-cross-check`, while the function itself ran fine. The script needs a copy of live to build
on, so nobody could upload that function.

Since then the script keeps its own record of every upload in `~/.claude/moodeng-uploads/sent/<function>/v<N>/`
(last 3): the files it sent, and the version and fingerprint (`ezbr_sha256`) Supabase showed right after.
The same record is written a second time to `~/.moodeng-upload-records/`: for a function that cannot be
downloaded the record is the only copy of what is live, so it must not depend on one folder.

- **The download fails at the start.** If the record has the version and the fingerprint live has now, the
  record is what is live, and the script builds on it. It says so with `LOOK`. No record, or another
  fingerprint (live was changed by something else), and it stops. Nothing is uploaded.
- **The read back fails after an upload** (exit 8, journal `ok-unread`). The upload went through, the script
  could not compare it. What speaks for it: the version went up by exactly one while the script held the lock.
  Check that the function answers. Do not upload by hand: the next run builds on the record.
- **No record at all** (a version uploaded before this existed, or by hand): `--live-copy <function>@<version>=<folder>`
  builds on a copy a person vouches for. The script cannot check it, uses it only when the download fails and
  live has exactly that version, and writes it to the journal. Only with George's yes.

## What it never does

- Upload code that is not on staging (`--unmerged-ok` exists for an emergency George asked for).
- Take your whole branch or the whole of staging. Other chats' merged work goes live only when their chat
  uploads it, or when you ask for one file with `--with-earlier`.

Tests: `src/test/uploadFunction.test.ts` runs the real script against a stand-in for Supabase
(`scripts/upload-function/fake-supabase.ts`), including "another chat uploads in the middle".
