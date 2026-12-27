// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pictureLink, usePictureLinks } from '@/app/admin/usePictureLinks';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const photo = (path: string) => ({ path, mime: 'image/jpeg' });
let n = 0;
const make = vi.fn(async (path: string) => `https://files.test/${path}?t=${++n}`);

let root: Root;
let box: HTMLDivElement;
let seen: Record<string, string>;
function List({ files }: { files: Array<{ path: string; mime: string }> }) {
   seen = usePictureLinks('proof-requests', files, make);
   return null;
}
const draw = (files: Array<{ path: string; mime: string }>) => act(async () => root.render(createElement(List, { files })));

beforeEach(() => {
   make.mockClear();
   box = document.createElement('div');
   root = createRoot(box);
});
afterEach(() => act(async () => root.unmount()));

describe('links for the pictures in a list', () => {
   it('asks once per picture, however often the list is drawn again', async () => {
      for (let i = 0; i < 40; i++) await draw([photo('a/1.jpg'), photo('a/2.jpg')]); // a new list each time, as the page does
      expect(make).toHaveBeenCalledTimes(2);
      expect(Object.keys(seen)).toEqual(['a/1.jpg', 'a/2.jpg']);
   });

   it('keeps the link of a picture that is shown, and asks only for the new one', async () => {
      await draw([photo('b/1.jpg')]);
      const first = seen['b/1.jpg'];
      await draw([photo('b/1.jpg'), photo('b/2.jpg')]);
      expect(seen['b/1.jpg']).toBe(first);
      expect(make).toHaveBeenCalledTimes(2);
   });

   it('leaves PDFs alone', async () => {
      await draw([{ path: 'c/1.pdf', mime: 'application/pdf' }]);
      expect(make).not.toHaveBeenCalled();
   });

   it('asks again after 8 minutes, and after a link that failed', async () => {
      const t = 1_000_000;
      await pictureLink('d', () => make('d'), t);
      await pictureLink('d', () => make('d'), t + 7 * 60_000);
      expect(make).toHaveBeenCalledTimes(1);
      await pictureLink('d', () => make('d'), t + 8 * 60_000);
      expect(make).toHaveBeenCalledTimes(2);
      await expect(pictureLink('e', () => Promise.reject(new Error('no')), t)).rejects.toThrow('no');
      await expect(pictureLink('e', () => make('e'), t)).resolves.toContain('/e?');
   });

   it('does not mix up two stores with the same path', async () => {
      await pictureLink('proof-requests/f', () => make('f'));
      await pictureLink('income-docs/f', () => make('f'));
      expect(make).toHaveBeenCalledTimes(2);
   });
});
