// Where each box of the rules map goes: a tree from a root, to the right or to both sides. No box ever covers another. Pure.
export type Branch = { id: string; children?: Branch[] };
export type Spot = { x: number; y: number; side: 1 | -1 };
export type Sizes = { w: number; h: number; gapX: number; gapY: number };
export type Layout = { width: number; height: number; spots: Map<string, Spot>; links: Array<{ from: string; to: string }> };

const leaves = (b: Branch): number => (b.children?.length ? b.children.reduce((sum, c) => sum + leaves(c), 0) : 1);
const depth = (b: Branch): number => 1 + Math.max(0, ...(b.children ?? []).map(depth));

/** The first half of the branches on the right, the rest on the left, split where the two sides are most even. */
const halves = (children: Branch[]): [Branch[], Branch[]] => {
   const all = children.reduce((sum, c) => sum + leaves(c), 0);
   let seen = 0;
   let cut = children.length;
   let best = Infinity;
   children.forEach((c, i) => {
      seen += leaves(c);
      const uneven = Math.abs(all - 2 * seen);
      if (uneven < best) [best, cut] = [uneven, i + 1];
   });
   return [children.slice(0, cut), children.slice(cut)];
};

/** `end`: one more box at the far right that some of the others lead to. */
export function layoutMap(root: Branch, size: Sizes, opts: { bothSides?: boolean; end?: { id: string; from: string[] } } = {}): Layout {
   const row = size.h + size.gapY;
   const col = size.w + size.gapX;
   const [right, left] = opts.bothSides ? halves(root.children ?? []) : [root.children ?? [], []];
   const rows = Math.max(1, ...[right, left].map((side) => side.reduce((sum, c) => sum + leaves(c), 0)));
   const cols = (side: Branch[]) => (side.length ? Math.max(...side.map(depth)) : 0);
   const rootX = cols(left) * col;
   const height = rows * row - size.gapY;
   const spots = new Map<string, Spot>();
   const links: Layout['links'] = [];

   const place = (side: Branch[], dir: 1 | -1) => {
      let next = (rows - side.reduce((sum, c) => sum + leaves(c), 0)) / 2;
      const put = (b: Branch, level: number, parent: string): number => {
         links.push({ from: parent, to: b.id });
         const at = b.children?.length ? middle(b.children.map((c) => put(c, level + 1, b.id))) : next++;
         spots.set(b.id, { x: rootX + dir * level * col, y: at * row, side: dir });
         return at;
      };
      side.forEach((c) => put(c, 1, root.id));
   };
   place(right, 1);
   place(left, -1);
   spots.set(root.id, { x: rootX, y: (height - size.h) / 2, side: 1 });

   let width = rootX + (cols(right) + 1) * col - size.gapX;
   if (opts.end) {
      spots.set(opts.end.id, { x: width + size.gapX, y: (height - size.h) / 2, side: 1 });
      width += col;
      for (const from of opts.end.from) links.push({ from, to: opts.end.id });
   }
   return { width, height, spots, links };
}
const middle = (ys: number[]) => (ys[0] + ys[ys.length - 1]) / 2;
