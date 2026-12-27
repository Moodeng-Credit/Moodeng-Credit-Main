import { useState } from 'react';

import CloseBox from '@/app/admin/close/CloseBox';
import { CLOSE_BOARD, CLOSE_EMPTY, CLOSE_NOW, fixtureAnswer } from '@/app/admin/close/closeFixtures';

// Dev only (/stuck-preview?state=close): the box with made-up people and no server. Dodong's message never goes out and
// Joy's is lost on the way, so both kinds of failure can be seen.

const wait = (ms: number) => new Promise((done) => window.setTimeout(done, ms));
const firstOf = (userId: string) => CLOSE_BOARD.people.find((p) => p.userId === userId)?.first ?? 'them';

/** The box alone, for a page that draws more around it. */
export function CloseSample({ state = 'close', aiName = 'our AI' }: { state?: string; aiName?: string }) {
   const [checking, setChecking] = useState(false);
   const [readAt, setReadAt] = useState(CLOSE_BOARD.readAt);
   const board =
      state === 'close-loading' || state === 'close-failed' ? null : state === 'close-empty' ? CLOSE_EMPTY : { ...CLOSE_BOARD, readAt };
   return (
      <CloseBox
         aiName={aiName}
         board={board}
         checking={checking}
         failed={state === 'close-failed' || state === 'close-old'}
         faces={{}}
         now={CLOSE_NOW}
         onAsk={async (userId, turns) => {
            await wait(700);
            return fixtureAnswer(firstOf(userId), turns[turns.length - 1].text);
         }}
         onOpenList={() => undefined}
         onCheckNow={() => {
            setChecking(true);
            window.setTimeout(() => {
               setChecking(false);
               setReadAt(new Date(CLOSE_NOW).toISOString());
            }, 1200);
         }}
         onSendDraft={async () => {
            await wait(600);
            return { ok: true };
         }}
         onStart={async (userId) => {
            await wait(600);
            if (userId === 'c-joy') throw new Error('lost');
            return userId === 'c-dodong'
               ? { ok: false, words: 'Messenger did not take it.' }
               : { ok: true, at: new Date(CLOSE_NOW + 24 * 3_600_000).toISOString() };
         }}
         onStop={async () => {
            await wait(400);
            return { ok: true };
         }}
         allInClaude="claude://new?q=Everyone"
         openInClaude={(userId) => `claude://new?q=${encodeURIComponent(`Tell me about ${firstOf(userId)}`)}`}
      />
   );
}

export default function ClosePreview(props: { state: string; aiName: string }) {
   return (
      <main className="min-h-screen px-4 py-6">
         <div className="mx-auto max-w-5xl">
            <CloseSample {...props} />
         </div>
      </main>
   );
}
