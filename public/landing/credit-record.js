// Credit record sections (2026-12-20). Marks each watched block "is-in" while it is on
// screen and takes the mark away once it has fully left, so stamps and slips play again every
// time (George, 2026-11-29). Nothing here checks prefers-reduced-motion: his Mac has it on.
(function () {
   var blocks = Array.prototype.slice.call(document.querySelectorAll('[data-cr-watch]'));
   if (!blocks.length || !('IntersectionObserver' in window)) return;
   document.documentElement.classList.add('cr-ready');
   var goIn = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (entry.isIntersecting) entry.target.classList.add('is-in');
         });
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.18 }
   );
   var goOut = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
         if (!entry.isIntersecting) entry.target.classList.remove('is-in');
      });
   });
   blocks.forEach(function (block) {
      goIn.observe(block);
      goOut.observe(block);
   });
})();
