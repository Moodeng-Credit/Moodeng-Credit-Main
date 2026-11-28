// "What people use it for": the cards come out of the phone when the section scrolls into view,
// then drift gently; the short lines below appear one at a time as each is scrolled to.
// Without JavaScript a <noscript> rule in each page shows everything. Loaded by both home pages.
(function () {
   var section = document.querySelector('.uses');
   if (!section) return;
   var bits = Array.prototype.slice.call(section.querySelectorAll('.uses-bit'));
   var stage = section.querySelector('.uses-stage') || section;
   var showCards = function () {
      section.classList.add('is-in');
      window.setTimeout(function () {
         section.classList.add('is-drifting');
      }, 1500);
   };
   if (!('IntersectionObserver' in window)) {
      showCards();
      bits.forEach(function (bit) {
         bit.classList.add('is-in');
      });
      return;
   }
   var cardObserver = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            cardObserver.disconnect();
            showCards();
         });
      },
      { threshold: 0.35 }
   );
   cardObserver.observe(stage);
   var bitObserver = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            bitObserver.unobserve(entry.target);
            entry.target.classList.add('is-in');
         });
      },
      { rootMargin: '0px 0px -14% 0px', threshold: 0.6 }
   );
   bits.forEach(function (bit) {
      bitObserver.observe(bit);
   });
})();
