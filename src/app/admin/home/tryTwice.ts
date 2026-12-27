// Home asks for many things at once, and on a busy moment the database stops one of them after 8 seconds. One quiet
// second try a little later nearly always works, so nobody has to press "Try again".

export const SECOND_TRY_MS = 4_000;

/** Runs a read, and once more after a short wait when it failed. The second failure is thrown. */
export async function tryTwice<T>(read: () => Promise<T>, waitMs: number = SECOND_TRY_MS): Promise<T> {
   try {
      return await read();
   } catch {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return read();
   }
}
