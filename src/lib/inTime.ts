/**
 * A weak line can leave a call open for minutes, with every button on the page waiting for it. After this long it counts as failed: the
 * page says so, keeps what they typed, and they can try again. (A file has its own, longer limit: keptUpload.)
 */
export const SAVE_LIMIT_MS = 20_000;
/** The list is only read: longer, because without an answer the form goes on without this step. */
export const LIST_LIMIT_MS = 30_000;
/** Sending what is uploaded: the server only writes it down, and a try that comes too late could be recorded twice. */
export const SUBMIT_LIMIT_MS = 60_000;
/** The call's answer, or a rejection when it takes too long. */
export const inTime = async <C extends PromiseLike<unknown>>(call: C, ms: number): Promise<Awaited<C>> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      return await Promise.race([
         call,
         new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('no answer in time')), ms);
         })
      ]);
   } finally {
      clearTimeout(timer);
   }
};
