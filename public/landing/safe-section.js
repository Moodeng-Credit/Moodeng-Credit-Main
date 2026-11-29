// "Is it safe?" section: the two circles slide in and meet when scrolled into view, then each short
// line appears as it is scrolled to. Everything goes back when it has fully left the screen, so it
// plays again on the way back (George, 2026-11-29: MAKE by KBank replays, ours played once).
// Without JavaScript a <noscript> rule shows everything. Loaded by both home pages.
(function () {
   var section = document.querySelector('.safe');
   if (!section) return;
   var bits = Array.prototype.slice.call(section.querySelectorAll('.safe-bit'));
   var circles = section.querySelector('.safe-circles') || section;
   if (!('IntersectionObserver' in window)) {
      section.classList.add('is-in');
      bits.forEach(function (bit) {
         bit.classList.add('is-in');
      });
      return;
   }
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) section.classList.remove('is-in');
            else if (entry.intersectionRatio >= 0.4) section.classList.add('is-in');
         });
      },
      { threshold: [0, 0.4] }
   ).observe(circles);
   // The reminder bubble types first.
   var chat = section.querySelector('.safe-chat');
   var typeTimer = 0;
   if (chat) section.classList.add('safe-motion');
   var bitIn = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting || entry.target.classList.contains('is-in')) return;
            entry.target.classList.add('is-in');
            if (entry.target === chat) {
               typeTimer = window.setTimeout(function () {
                  chat.classList.add('is-typed');
               }, 1500);
            }
         });
      },
      { rootMargin: '0px 0px -14% 0px', threshold: 0.6 }
   );
   var bitOut = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
         if (entry.isIntersecting) return;
         entry.target.classList.remove('is-in');
         if (entry.target === chat) {
            window.clearTimeout(typeTimer);
            chat.classList.remove('is-typed');
         }
      });
   });
   bits.forEach(function (bit) {
      bitIn.observe(bit);
      bitOut.observe(bit);
   });
})();
