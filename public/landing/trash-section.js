// "Throw these away": the bin animation starts when the orange card is half in view and starts over
// each time it comes back. Without JavaScript the three chips simply stay visible. Loaded by both home pages.
(function () {
   var section = document.querySelector('.trash');
   if (!section) return;
   if (!('IntersectionObserver' in window)) return section.classList.add('is-in');
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) section.classList.remove('is-in');
            else if (entry.intersectionRatio >= 0.5) section.classList.add('is-in');
         });
      },
      { threshold: [0, 0.5] }
   ).observe(section.querySelector('.trash-bin-card') || section);
})();
