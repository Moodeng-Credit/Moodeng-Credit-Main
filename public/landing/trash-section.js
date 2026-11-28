// "Throw these away": the bin animation starts when the section scrolls into view and pauses when
// it leaves. Without JavaScript the three chips simply stay visible. Loaded by both home pages.
(function () {
   var section = document.querySelector('.trash');
   if (!section) return;
   if (!('IntersectionObserver' in window)) return section.classList.add('is-in');
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            section.classList.toggle('is-in', entry.isIntersecting);
         });
      },
      { threshold: 0.35 }
   ).observe(section);
})();
