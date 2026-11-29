// "What people use it for": the cards come out of the phone when the section scrolls into view,
// then drift gently; the short lines below appear one at a time as each is scrolled to.
// Everything goes back when it has fully left the screen, so it plays again on the way back
// (George, 2026-11-29: MAKE by KBank replays, ours played once and stayed done).
// Without JavaScript a <noscript> rule in each page shows everything. Loaded by both home pages.
(function () {
   var section = document.querySelector('.uses');
   if (!section) return;
   var bits = Array.prototype.slice.call(section.querySelectorAll('.uses-bit'));
   var stage = section.querySelector('.uses-stage') || section;
   var driftTimer = 0;
   var showCards = function () {
      if (section.classList.contains('is-in')) return;
      section.classList.add('is-in');
      driftTimer = window.setTimeout(function () {
         section.classList.add('is-drifting');
      }, 1500);
   };
   var hideCards = function () {
      window.clearTimeout(driftTimer);
      section.classList.remove('is-in', 'is-drifting');
   };
   if (!('IntersectionObserver' in window)) {
      showCards();
      bits.forEach(function (bit) {
         bit.classList.add('is-in');
      });
      return;
   }
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) hideCards();
            else if (entry.intersectionRatio >= 0.35) showCards();
         });
      },
      { threshold: [0, 0.35] }
   ).observe(stage);
   var bitIn = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (entry.isIntersecting) entry.target.classList.add('is-in');
         });
      },
      { rootMargin: '0px 0px -14% 0px', threshold: 0.6 }
   );
   var bitOut = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
         if (!entry.isIntersecting) entry.target.classList.remove('is-in');
      });
   });
   bits.forEach(function (bit) {
      bitIn.observe(bit);
      bitOut.observe(bit);
   });
})();
