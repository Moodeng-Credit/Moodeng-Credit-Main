// ReservedSlot (src/components/ReservedSlot.tsx) puts a plain div around a home card. The "exactly the base branch"
// fixtures are about the cards, so those wrappers come off before comparing: an empty one goes, a filled one leaves its
// card. A slot that keeps room (it has a style) stays in, and fails the comparison.
const SLOT = /<div data-reserved-slot="[^"]*" class="flex flex-col gap-4 empty:hidden( px-5)?">/;

export const withoutSlots = (html: string): string => {
   const found = SLOT.exec(html);
   if (!found) return html;
   const start = found.index + found[0].length;
   let depth = 1;
   let end = start;
   for (const tag of html.slice(start).matchAll(/<div\b|<\/div>/g)) {
      depth += tag[0] === '</div>' ? -1 : 1;
      end = start + tag.index;
      if (depth === 0) break;
   }
   const inside = html.slice(start, end);
   // The balance card's slot took the place of its own wrapper.
   const card = found[1] ? `<div class="px-5 empty:hidden">${inside}</div>` : inside;
   return withoutSlots(html.slice(0, found.index) + card + html.slice(end + '</div>'.length));
};
