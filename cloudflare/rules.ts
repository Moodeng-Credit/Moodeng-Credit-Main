// The address rules of the website, for Cloudflare. There is ONE list of rules: `routes` in vercel.json. This file only
// knows how to follow it, so an address added there works on both hosts and the two can't drift apart.
//
// Pure: no Cloudflare in here, so src/test/cloudflareRules.test.ts can check it.

export type Rule = {
   src?: string;
   dest?: string;
   status?: number;
   methods?: string[];
   headers?: Record<string, string>;
   continue?: boolean;
   has?: unknown[];
   handle?: string;
};

export type Answer = {
   /** Files to try, in this order. */
   files: string[];
   /** Another server that answers instead of a file. */
   proxy: string | null;
   /** When no file is there (or none is asked for). */
   status: number;
   headers: Record<string, string>;
};

const fill = (to: string, m: RegExpExecArray) => to.replace(/\$(\d)/g, (_all, n: string) => m[Number(n)] ?? '');

/**
 * What to do with this address. Cloudflare serves a file that exists by itself, without asking us, so this is only about
 * the addresses that are not a file. Rules with `has` choose the copies packed for Vercel: Cloudflare packs by itself.
 */
export const answerFor = (rules: readonly Rule[], path: string, method: string): Answer => {
   const headers: Record<string, string> = {};
   const files: string[] = [];
   let at = path;
   // Before "filesystem": the first rule with a `dest` names the file. After it: what to do when that file is not there.
   let named = false;
   let after = false;
   for (const rule of rules) {
      if (rule.handle === 'filesystem') {
         if (!named) files.push(at);
         after = true;
         continue;
      }
      if (rule.handle) break;
      if (!rule.src || rule.has) continue;
      if (!after && named) continue;
      if (rule.methods && !rule.methods.includes(method)) continue;
      const m = new RegExp(rule.src).exec(at);
      if (!m) continue;
      Object.assign(headers, rule.headers);
      if (rule.continue) continue;
      const to = rule.dest ? fill(rule.dest, m) : null;
      if (to?.startsWith('https://')) return { files: [], proxy: to, status: 502, headers };
      if (!to) return { files, proxy: null, status: rule.status ?? 404, headers };
      files.push(to);
      // A page whose file is missing is not the end: Vercel goes on with the rules after "filesystem", and so do we.
      if (after) return { files, proxy: null, status: 404, headers };
      at = to;
      named = true;
   }
   return { files, proxy: null, status: 404, headers };
};

export type Part = { start: number; end: number } | 'whole' | 'none';

/**
 * Which bytes of a file a `Range` header asks for. iPhones only play a video that is given to them in parts, and
 * Cloudflare's own file server always sends the whole file. 'whole' = no usable Range, send everything; 'none' = the
 * part is outside the file (answer 416).
 */
export const partOf = (range: string | null, size: number): Part => {
   const m = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? '');
   if (!m || (!m[1] && !m[2])) return 'whole';
   if (!m[1]) {
      const last = Number(m[2]);
      return last > 0 && size > 0 ? { start: Math.max(0, size - last), end: size - 1 } : 'none';
   }
   const start = Number(m[1]);
   const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
   return start < size && start <= end ? { start, end } : 'none';
};
