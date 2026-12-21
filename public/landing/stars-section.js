// "Moo-borrowers" stars: the five stars slide in from the right each time the block is scrolled to.
// Without JavaScript everything is simply visible. Loaded by both home pages.
(function () {
   var block = document.querySelector('.moo-stars');
   if (!block || !('IntersectionObserver' in window)) return;
   block.classList.add('moo-ready');
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) block.classList.remove('is-in');
            else if (entry.intersectionRatio >= 0.5) block.classList.add('is-in');
         });
      },
      { threshold: [0, 0.5] }
   ).observe(block);
})();
