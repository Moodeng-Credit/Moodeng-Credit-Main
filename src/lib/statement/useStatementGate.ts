// Statement step: does this place show it? my_statement_state() once (and again on refresh()). Until it
// answers, and whenever it fails, the answer is "no" (gate 'none'): today's screen, unchanged.
import { useCallback, useEffect, useRef, useState } from 'react';

import type { IntakeRead, UploadFile } from '@/lib/intake/cards';
import { fetchStatementState } from '@/lib/statement/api';
import { type Context, type Gate, gateOf, type StatementState } from '@/lib/statement/machine';

export const useStatementGate = (context: Context, enabled: boolean) => {
   const [state, setState] = useState<StatementState | null>(null);
   const [loading, setLoading] = useState(enabled);
   // One call at a time: a second refresh while one is on its way shares it (a waiting send never loops).
   const inflight = useRef<Promise<StatementState | null> | null>(null);
   const refresh = useCallback(() => {
      if (inflight.current) return inflight.current;
      setLoading(true);
      const p = fetchStatementState().then((s) => {
         inflight.current = null;
         setState(s);
         setLoading(false);
         return s;
      });
      inflight.current = p;
      return p;
   }, []);
   useEffect(() => {
      if (enabled) void refresh();
      else setLoading(false);
   }, [enabled, refresh]);
   const gate: Gate = enabled ? gateOf(state, context) : 'none';
   return { state, gate, loading: enabled && loading, refresh };
};

/** A statement file as the income questions' GCash answer (the server checks the path and the count). */
export const asUploadFile = (path: string): UploadFile => ({
   path,
   name: 'statement',
   mime: path.endsWith('.pdf')
      ? 'application/pdf'
      : path.endsWith('.png')
        ? 'image/png'
        : path.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg',
   size: 1
});

/**
 * They could not give a statement (a person decides): the GCash card's read is marked so the interviewer and its
 * help rounds never ask for the history again (the server marks the saved read the same way).
 */
export const STATEMENT_NONE_READ: IntakeRead = {
   path: '',
   status: 'unreadable',
   readable: false,
   doc_type: null,
   monthly_php: null,
   period_days: null,
   currency: null,
   warnings: [],
   statement: 'none'
};
