// A full-screen layer (position:fixed; inset:0) covers the LAYOUT viewport. When the page is zoomed in (an
// iPhone double-tap or a pinch) or Chrome on Android has widened the layout viewport (anything on the page
// wider than the phone), that is bigger than what the phone shows: the layer's edges, buttons and pads end up
// off screen. This keeps such a layer on exactly the visual viewport, counter-scaled so it looks unzoomed.

import { type RefObject, useEffect } from 'react';

export function useVisualViewportFit(ref: RefObject<HTMLElement | null>) {
   useEffect(() => {
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      const el = ref.current;
      if (!vv || !el) return;
      const fit = () => {
         const s = vv.scale || 1;
         const off =
            Math.abs(s - 1) > 0.01 ||
            Math.abs(vv.offsetLeft) > 0.5 ||
            Math.abs(vv.offsetTop) > 0.5 ||
            vv.width < window.innerWidth - 1 ||
            vv.height < window.innerHeight - 1;
         const st = el.style;
         if (!off) {
            st.left = st.top = st.width = st.height = st.right = st.bottom = st.transform = st.transformOrigin = '';
            return;
         }
         st.left = `${vv.offsetLeft}px`;
         st.top = `${vv.offsetTop}px`;
         st.right = st.bottom = 'auto';
         st.width = `${vv.width * s}px`;
         st.height = `${vv.height * s}px`;
         st.transformOrigin = '0 0';
         st.transform = `scale(${1 / s})`;
      };
      fit();
      vv.addEventListener('resize', fit);
      vv.addEventListener('scroll', fit);
      return () => {
         vv.removeEventListener('resize', fit);
         vv.removeEventListener('scroll', fit);
      };
   }, [ref]);
}
