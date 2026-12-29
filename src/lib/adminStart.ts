/** Which admin file an address needs, for somebody who is signed in here: App.tsx starts that download at once. */
export const adminFileFor = (pathname: string, signedIn: boolean): 'panel' | 'person' | null => {
   if (!signedIn) return null;
   if (/^\/admin\/user\/[^/]+\/?$/.test(pathname)) return 'person';
   // These two have a file of their own.
   if (/^\/admin\/(income-checks\/[^/]+|lessons-preview)\/?$/.test(pathname)) return null;
   return /^\/admin(\/[^/]+)?\/?$/.test(pathname) ? 'panel' : null;
};
