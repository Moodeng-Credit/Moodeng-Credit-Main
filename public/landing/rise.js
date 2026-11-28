// Groups marked data-rise: their children rise in one after another the first time the group is
// scrolled into view. Loaded by both home pages.
(function () {
   var groups = Array.prototype.slice.call(document.querySelectorAll('[data-rise]'));
   if (!groups.length || !('IntersectionObserver' in window)) return;
   document.documentElement.classList.add('rise-ready');
   var observer = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            observer.unobserve(entry.target);
            entry.target.classList.add('is-risen');
         });
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.15 }
   );
   groups.forEach(function (group) {
      observer.observe(group);
   });
})();
