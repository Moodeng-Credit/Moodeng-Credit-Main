'use client';

import { useCallback } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { MODE_LINE, rulesLine } from '@/app/admin/agencies/agenciesModel';
import { AgencyActionsContext, useAgencyActionsState } from '@/app/admin/agencies/agencyActions';
import CompaniesPart from '@/app/admin/agencies/CompaniesPart';
import ConfirmationsPart from '@/app/admin/agencies/ConfirmationsPart';
import PaydayListsPart from '@/app/admin/agencies/PaydayListsPart';
import RecordsPart from '@/app/admin/agencies/RecordsPart';
import { PageIcon } from '@/app/admin/PageIcon';
import { Pill } from '@/app/admin/user/pageParts';
import { AGENCY_BOARD_QUERY_KEY, type AgencyBoard, fetchAgencyBoard } from '@/lib/agency/admin';

// Money → Agencies (/admin/agencies; switch agency_flow): companies that confirm their staff and take repayments
// from pay. Never recorded: names and amounts (ph-no-capture: PostHog, data-clarity-mask: Clarity).

type ReadError = { message: string; retry: () => void };

function ReadFailed({ message, retry }: ReadError) {
   return (
      <div className="rounded-2xl border border-red-900 bg-red-950 p-4" role="alert">
         <p className="text-base font-bold text-red-300">Could not load the agencies.</p>
         <p className="mt-1 break-words text-xs text-red-300">{message}</p>
         <button
            className="mt-2 min-h-[44px] rounded-xl border border-[#3d1f6e] px-4 text-sm font-semibold text-[#c9bde0]"
            onClick={retry}
            type="button"
         >
            Try again
         </button>
      </div>
   );
}

function Board({
   board,
   preview,
   error,
   onSaved
}: {
   board: AgencyBoard | undefined;
   preview: boolean;
   error: ReadError | null;
   onSaved: () => void;
}) {
   const actions = useAgencyActionsState(preview, onSaved);
   const tone = board ? ({ off: 'default', test: 'warn', on: 'good' } as const)[board.mode] : 'default';
   return (
      <AgencyActionsContext.Provider value={actions}>
         <div className="ph-no-capture mx-auto max-w-[1100px] space-y-8" data-clarity-mask="true" data-testid="agencies">
            <div className="space-y-2">
               <h2 className="text-2xl font-black text-white sm:text-3xl">
                  <PageIcon tab="agencies" />
                  Agencies
               </h2>
               {board ? (
                  <>
                     <p className="flex flex-wrap items-center gap-2 text-base text-white">
                        <Pill tone={tone}>{board.mode}</Pill> {MODE_LINE[board.mode]}
                     </p>
                     <p className="text-sm text-[#a89bb8]">{rulesLine(board.rules)}</p>
                  </>
               ) : null}
            </div>
            {error ? <ReadFailed {...error} /> : null}
            {!board && !error ? <p className="text-lg text-[#a89bb8]">Loading…</p> : null}
            {board ? (
               <>
                  <CompaniesPart employers={board.employers} />
                  <ConfirmationsPart employers={board.employers} workers={board.workers} />
                  <PaydayListsPart employers={board.employers} paydays={board.paydays} today={board.today} />
                  <RecordsPart board={board} />
               </>
            ) : null}
         </div>
      </AgencyActionsContext.Provider>
   );
}

function LiveBoard() {
   const queryClient = useQueryClient();
   const query = useQuery({ queryKey: AGENCY_BOARD_QUERY_KEY, queryFn: fetchAgencyBoard });
   const onSaved = useCallback(() => void queryClient.invalidateQueries({ queryKey: AGENCY_BOARD_QUERY_KEY }), [queryClient]);
   // A failed refresh keeps the last board on screen, so a link that was just made is not lost.
   const error = query.isError ? { message: query.error.message, retry: () => void query.refetch() } : null;
   return <Board board={query.data} error={error} onSaved={onSaved} preview={false} />;
}

const nothingSaved = () => undefined;

/** preview: a made-up board. It asks the server nothing and saves nothing. */
export default function AgenciesSection({ preview }: { preview?: AgencyBoard }) {
   return preview ? <Board board={preview} error={null} onSaved={nothingSaved} preview /> : <LiveBoard />;
}
