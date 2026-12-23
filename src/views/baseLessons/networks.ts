// Networks, jeepney signboards and the small random helpers shared by the lessons and games.
// Ported from the prototype (base-cards.html). The metaphor: USDC is the money, the network is the
// jeep it rides, only the BASE jeep stops at "your Moodeng app".

export type BaseApp = 'GCrypto' | 'PDAX';
export type Net = 'Base' | 'Worldchain' | 'Polygon' | 'Solana' | 'Avalanche' | 'BNB' | 'Ethereum';
export type Rng = () => number;

export const NET: Record<Net, { c: string }> = {
   Base: { c: '#0052ff' },
   Worldchain: { c: '#1f1f24' },
   Polygon: { c: '#8247e5' },
   Solana: { c: '#0f9d7a' },
   Avalanche: { c: '#e84142' },
   BNB: { c: '#b8860b' },
   Ethereum: { c: '#627eea' }
};

export const WRONG: Net[] = ['Worldchain', 'Polygon', 'Solana', 'Avalanche', 'BNB', 'Ethereum'];

// PDAX shows Worldchain (owner's screenshot). GCrypto: plain USDC (= Ethereum) and USDCPOL, the two that take a
// 0x address and lose the money (2026-12-02 a borrower repaid on Ethereum from GCrypto; Solana can't take a 0x
// address, so it was the least useful wrong pick). GCrypto is the default.
export const wrongNets = (app: BaseApp | null | undefined): Net[] => (app === 'PDAX' ? ['Worldchain', 'Polygon'] : ['Ethereum', 'Polygon']);

export type CoinLabel = { name: string; sub?: string };
/** What a network's USDC is called in the borrower's own app. The games show these names, not network names (2026-12-23):
 * the real mistake is picking plain "USDC" in the app. GCrypto shows Base USDC as "USDC (Base)" on the send form and
 * "USDCBASE" on the confirm screen, so its rounds take turns. PDAX puts the network under the name. */
export function coinLabel(app: BaseApp | null | undefined, net: Net, round = 0): CoinLabel {
   if (app === 'PDAX') return { name: net === 'Base' ? 'USDCBASE' : net === 'Polygon' ? 'USDCPOL' : 'USDC', sub: net };
   if (net === 'Base') return { name: round % 2 === 0 ? 'USDC (Base)' : 'USDCBASE' };
   return { name: net === 'Polygon' ? 'USDCPOL' : 'USDC' };
}

/** The typed answer at the end of the quiz: "Base" in any case/spacing; "USDC (Base)" / "USDCBASE" also count. */
export function typedIsBase(text: string): boolean {
   const t = text.toLowerCase().replace(/[^a-z]/g, '');
   return t === 'base' || t === 'usdcbase' || t === 'basenetwork';
}

export const randInt = (rng: Rng, n: number) => Math.floor(rng() * n);

export function shuffle<T>(a: T[], rng: Rng = Math.random): T[] {
   for (let i = a.length - 1; i > 0; i--) {
      const j = randInt(rng, i + 1);
      [a[i], a[j]] = [a[j], a[i]];
   }
   return a;
}

/** Small seeded generator (mulberry32) for tests and bots. */
export function seeded(seed: number): Rng {
   let s = seed >>> 0;
   return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
   };
}

/** A shuffled order of Base + the wrong networks where Base never sits at `lastBase` again. */
export function orderWithBaseMoved(nets: Net[], lastBase: number, rng: Rng): Net[] {
   let ord: Net[];
   let guard = 0;
   do {
      ord = shuffle(nets.slice(), rng);
      guard++;
   } while (ord.indexOf('Base') === lastBase && guard < 50);
   if (ord.indexOf('Base') === lastBase) {
      const i = ord.indexOf('Base');
      const j = (i + 1) % ord.length;
      [ord[i], ord[j]] = [ord[j], ord[i]];
   }
   return ord;
}

export function jeepSvg(label: string, c: string): string {
   const t = label.toUpperCase();
   const fs = t.length > 8 ? 15 : t.length > 6 ? 18 : 21;
   const tl = t.length > 8 ? ' textLength="104" lengthAdjust="spacingAndGlyphs"' : '';
   return `<svg class="jeep" viewBox="0 -8 120 90" role="img" aria-label="${label}"><rect x="1.5" y="-6.5" width="117" height="34" rx="8" fill="${c}" stroke="#fff" stroke-width="2.5"/><text x="60" y="${10.5 + fs * 0.36}" text-anchor="middle"${tl} font-size="${fs}" font-weight="900" fill="#fff" letter-spacing=".4">${t}</text><path d="M8 66V42q0-8 8-8h68q6 0 9 5l8 13q11 2 11 9v5z" fill="#fff" stroke="#3b2f4a" stroke-width="3" stroke-linejoin="round"/><rect x="9.5" y="54" width="101" height="6" fill="${c}"/><rect x="17" y="39" width="16" height="11" rx="2" fill="#d9ecff" stroke="#3b2f4a" stroke-width="2"/><rect x="39" y="39" width="16" height="11" rx="2" fill="#d9ecff" stroke="#3b2f4a" stroke-width="2"/><rect x="61" y="39" width="16" height="11" rx="2" fill="#d9ecff" stroke="#3b2f4a" stroke-width="2"/><path d="M83 39h5l6 11H83z" fill="#d9ecff" stroke="#3b2f4a" stroke-width="2" stroke-linejoin="round"/><circle cx="32" cy="68" r="9" fill="#3b2f4a"/><circle cx="32" cy="68" r="3.5" fill="#fff"/><circle cx="92" cy="68" r="9" fill="#3b2f4a"/><circle cx="92" cy="68" r="3.5" fill="#fff"/></svg>`;
}

export const jeep = (n: Net) => jeepSvg(n, NET[n].c);

export const ASSET = (name: string) => `/base-lessons/${name}`;
