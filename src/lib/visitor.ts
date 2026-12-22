import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * A visitor has no account in this browser: signed out, or a guest session that has not confirmed an email yet
 * (anyone can start one). The server gives a visitor no names, usernames or wallet addresses of other people
 * (migration 20261222180000_visitors_no_names_no_wallets.sql), so the public screens ask the two visitor
 * functions for what they show: visitor_request_board() and visitor_loan_card().
 */
export type VisitorKind = 'signed-out' | 'guest';

export const visitorKindOf = (user: { is_anonymous?: boolean } | null | undefined): VisitorKind | null =>
   !user ? 'signed-out' : user.is_anonymous === true ? 'guest' : null;

/** Who is using this browser: signed out, a guest session, or (null) a person with an account. */
export const getVisitorKind = async (): Promise<VisitorKind | null> => {
   const { data } = await getSupabaseBrowserClient().auth.getSession();
   return visitorKindOf(data.session?.user);
};

/** Shown where a borrower's name would be, to a visitor who is not given it. Reads well after "by" and "Support". */
export const VISITOR_BORROWER_NAME = 'a Moodeng borrower';

/** Why a profile page could not load its person. A person with an account is told it was not found. */
export type ProfileUnavailableReason = VisitorKind | 'missing';
export const whyProfileUnavailable = async (): Promise<ProfileUnavailableReason> => (await getVisitorKind()) ?? 'missing';

/** A visitor's list: what the table gave them (a guest's own loans) plus the board's requests, newest first. */
export const addVisitorBoard = <T extends { id: string; createdAt?: string | null }>(own: T[], board: T[]): T[] => {
   const seen = new Set(own.map((loan) => loan.id));
   return [...own, ...board.filter((loan) => !seen.has(loan.id))].sort((a, b) =>
      String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))
   );
};
