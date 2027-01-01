/**
 * Waits until the browser has drawn what was just set (a pressed button, a spinner), so heavy work right after a tap never holds the answer to that
 * tap back. A page in the background draws nothing: then a short timer goes on.
 */
export const afterPaint = (): Promise<void> =>
   new Promise((done) => {
      const timer = setTimeout(done, 120);
      if (typeof requestAnimationFrame !== 'function') return;
      requestAnimationFrame(() =>
         setTimeout(() => {
            clearTimeout(timer);
            done();
         }, 0)
      );
   });
