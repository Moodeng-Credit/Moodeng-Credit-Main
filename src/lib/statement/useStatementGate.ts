// Statement step: does this place show it? my_statement_state() once (and again on refresh()). Until it
// answers, and whenever it fails, the answer is "no" (gate 'none'): today's screen, unchanged.
import { useCallback, useEffect, useRef, useState } from 'react';

import type { UploadFile } from '@/lib/intake/cards';
import { fetchStatementState } from '@/lib/statement/api';
import { type Context, type Gate, gateOf, type StatementState } from '@/lib/statement/machine';

export const useStatementGate = (context: Context, enabled: boolean) => {
   const [state, setState] = useState<StatementState | null>(null);
   const [loading, setLoading] = useState(enabled);
   const seq = useRef(0);
   const refresh = useCallback(async () => {
      const n = ++seq.current;
      setLoading(true);
      const s = await fetchStatementState();
      if (n === seq.current) {
         setState(s);
         setLoading(false);
      }
      return s;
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
