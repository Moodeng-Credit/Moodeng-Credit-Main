// Groups marked data-rise: their children rise in one after another each time the group is
// scrolled into view, and go back once it has fully left the screen so it plays again
// (George, 2026-11-29). Loaded by both home pages.
(function () {
   var groups = Array.prototype.slice.call(document.querySelectorAll('[data-rise]'));
   if (!groups.length || !('IntersectionObserver' in window)) return;
   document.documentElement.classList.add('rise-ready');
   var riseIn = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (entry.isIntersecting) entry.target.classList.add('is-risen');
         });
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.15 }
   );
   var riseOut = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
         if (!entry.isIntersecting) entry.target.classList.remove('is-risen');
      });
   });
   groups.forEach(function (group) {
      riseIn.observe(group);
      riseOut.observe(group);
   });
})();
