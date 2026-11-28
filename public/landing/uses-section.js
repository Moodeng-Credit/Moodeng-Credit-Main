// "What people use it for" cards: rise in when the section scrolls into view, then drift gently.
// Without JavaScript a <noscript> rule in each page shows the cards. Loaded by both home pages.
(function () {
   var section = document.querySelector('.uses');
   if (!section) return;
   var show = function () {
      section.classList.add('is-in');
      window.setTimeout(function () {
         section.classList.add('is-drifting');
      }, 1300);
   };
   if (!('IntersectionObserver' in window)) return show();
   var observer = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            observer.disconnect();
            show();
         });
      },
      { threshold: 0.2 }
   );
   observer.observe(section);
})();
