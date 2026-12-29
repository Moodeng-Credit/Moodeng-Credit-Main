/** /admin and /follow-up: screens where the team sees other people's details. */
export const isTeamScreen = (path: string = typeof window === 'undefined' ? '' : window.location.pathname): boolean =>
   /^\/(admin|follow-up)(\/|$)/i.test(path);
