/** Runs `work` on every item, `size` at a time, and gives the results back in the items' order. Pure. */
export const inGroups = async <T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> => {
   const out: R[] = [];
   for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(work))));
   return out;
};
