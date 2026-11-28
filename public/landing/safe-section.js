// "Is it safe?" section: the two circles slide in and meet when scrolled into view, then each short
// line appears as it is scrolled to. Without JavaScript a <noscript> rule shows everything.
// Loaded by both home pages.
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
   var circleObserver = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            circleObserver.disconnect();
            section.classList.add('is-in');
         });
      },
      { threshold: 0.4 }
   );
   circleObserver.observe(circles);
   // The reminder bubble types first (skipped when the visitor prefers less motion).
   var chat = section.querySelector('.safe-chat');
   var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
   if (chat && !calm) section.classList.add('safe-motion');
   var bitObserver = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            bitObserver.unobserve(entry.target);
            entry.target.classList.add('is-in');
            if (entry.target === chat) {
               window.setTimeout(function () {
                  chat.classList.add('is-typed');
               }, 1500);
            }
         });
      },
      { rootMargin: '0px 0px -14% 0px', threshold: 0.6 }
   );
   bits.forEach(function (bit) {
      bitObserver.observe(bit);
   });
})();
