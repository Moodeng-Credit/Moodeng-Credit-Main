// Banner strip under the first screen: three banners take turns every few seconds. Swiping, the
// dots and the keyboard work too; it waits while the pointer is over it or after someone swipes,
// and only runs while it is on screen. Without JavaScript the banners can simply be swiped.
// Loaded by both home pages.
(function () {
   var section = document.querySelector('.promo');
   if (!section) return;
   var track = section.querySelector('.promo-track');
   var slides = Array.prototype.slice.call(section.querySelectorAll('.promo-slide'));
   var dots = Array.prototype.slice.call(section.querySelectorAll('.promo-dots button'));
   if (!track || slides.length < 2) return;
   var index = 0;
   var timer = 0;
   var hold = false;
   var mark = function (to) {
      index = to;
      slides.forEach(function (slide, i) {
         slide.classList.toggle('is-on', i === index);
      });
      dots.forEach(function (dot, i) {
         dot.classList.toggle('is-on', i === index);
         dot.setAttribute('aria-current', i === index ? 'true' : 'false');
      });
   };
   var go = function (to) {
      to = (to + slides.length) % slides.length;
      track.scrollTo({ left: slides[to].offsetLeft - track.offsetLeft, behavior: 'smooth' });
      mark(to);
   };
   var stop = function () {
      window.clearInterval(timer);
      timer = 0;
   };
   var start = function () {
      stop();
      timer = window.setInterval(function () {
         if (!hold) go(index + 1);
      }, 5500);
   };
   dots.forEach(function (dot, i) {
      dot.addEventListener('click', function () {
         go(i);
         start();
      });
   });
   // Swiping by hand: follow whichever banner ends up in the middle.
   var settle = 0;
   track.addEventListener(
      'scroll',
      function () {
         window.clearTimeout(settle);
         settle = window.setTimeout(function () {
            var best = 0;
            slides.forEach(function (slide, i) {
               if (Math.abs(slide.offsetLeft - track.offsetLeft - track.scrollLeft) < Math.abs(slides[best].offsetLeft - track.offsetLeft - track.scrollLeft)) best = i;
            });
            if (best !== index) mark(best);
         }, 120);
      },
      { passive: true }
   );
   section.addEventListener('pointerenter', function () { hold = true; });
   section.addEventListener('pointerleave', function () { hold = false; });
   track.addEventListener('touchstart', start, { passive: true });
   section.classList.add('promo-ready');
   mark(0);
   if (!('IntersectionObserver' in window)) {
      section.classList.add('is-in');
      return start();
   }
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            section.classList.toggle('is-in', entry.isIntersecting);
            if (entry.isIntersecting) start();
            else stop();
         });
      },
      { threshold: 0.3 }
   ).observe(section);
})();
