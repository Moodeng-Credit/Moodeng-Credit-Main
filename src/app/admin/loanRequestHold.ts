// Why a loan request is not on the board yet, in the team's words. Pure.

const HOLD: Record<string, { badge: string; text: string }> = {
   awaiting_proof: {
      badge: 'Waiting for papers',
      text: 'Lenders can’t see it yet. They still owe us something we asked for, or nobody has looked at what they sent.'
   },
   awaiting_call: { badge: 'Waiting for the call', text: 'Lenders can’t see it yet. It goes up once their video call is marked as done.' },
   team_check: { badge: 'A person must look', text: 'Lenders can’t see it. Their history shows a little betting: approve it or remove it in Requests.' },
   over_cap: { badge: 'Over their cap', text: 'Lenders can’t see it. They asked for more than their cap allows.' }
};

export const holdWords = (hold: string | null): { badge: string; text: string } | null =>
   hold === null ? null : (HOLD[hold] ?? { badge: 'On hold', text: 'Lenders can’t see it yet.' });
