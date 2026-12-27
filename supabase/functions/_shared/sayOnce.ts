// Not the same automatic message to the same person again (George, 2026-12-27). Ask right before sending; the database
// answers yes to only one of two that ask in the same second (migration 20261227070000_messenger_say_once.sql).
// For messages nobody would miss the second time. Not for an answer they are waiting for (a menu, a next question).

// deno-lint-ignore no-explicit-any
type Svc = any;

export const HOUR_MIN = 60;
export const DAY_MIN = 24 * 60;

/** True = send it. Already said in the last `minutes`, or we could not find out = false. Never throws. */
export const sayOnce = async (svc: Svc, contactId: string, key: string, minutes: number): Promise<boolean> => {
   try {
      const { data, error } = await svc.rpc('messenger_say_once', { p_contact: contactId, p_key: key, p_minutes: minutes });
      if (error) throw new Error(error.message);
      if (data !== true) console.log(`[say once] ${key}: already said, staying quiet`);
      return data === true;
   } catch (err) {
      console.error('[say once] could not check', key, err instanceof Error ? err.message : err);
      return false;
   }
};

/** It did not go out after all: the next one may. Never throws. */
export const unsay = async (svc: Svc, contactId: string, key: string): Promise<void> => {
   try {
      await svc.from('messenger_said').delete().eq('contact_id', contactId).eq('key', key);
   } catch (err) {
      console.error('[say once] could not undo', key, err instanceof Error ? err.message : err);
   }
};
