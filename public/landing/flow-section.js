// "Watch a loan happen": the phone plays through four real app screens while the matching step
// lights up; tapping a step jumps to it. Also counts the numbers block up when it scrolls into
// view (elements with data-count). Without JavaScript the first screen and the final numbers show.
// Loaded by both home pages.
(function () {
   var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
   var hasObserver = 'IntersectionObserver' in window;

   var section = document.querySelector('.flow');
   if (section) {
      var screens = Array.prototype.slice.call(section.querySelectorAll('.flow-phone img'));
      var steps = Array.prototype.slice.call(section.querySelectorAll('.flow-steps li'));
      var dots = Array.prototype.slice.call(section.querySelectorAll('.flow-dots i'));
      var index = 0;
      var timer = null;
      var show = function (next) {
         index = (next + screens.length) % screens.length;
         screens.forEach(function (el, i) {
            el.classList.toggle('is-on', i === index);
         });
         steps.forEach(function (el, i) {
            el.classList.toggle('is-on', i === index);
         });
         dots.forEach(function (el, i) {
            el.classList.toggle('is-on', i === index);
            el.classList.toggle('is-done', i < index);
         });
      };
      var play = function () {
         if (reduce || timer) return;
         section.classList.add('is-playing');
         timer = window.setInterval(function () {
            show(index + 1);
         }, 2800);
      };
      var stop = function () {
         window.clearInterval(timer);
         timer = null;
      };
      steps.forEach(function (step, i) {
         var button = step.querySelector('button');
         if (!button) return;
         button.addEventListener('click', function () {
            stop();
            show(i);
            play();
         });
      });
      show(0);
      if (hasObserver) {
         new IntersectionObserver(
            function (entries) {
               entries.forEach(function (entry) {
                  if (entry.isIntersecting) {
                     section.classList.add('is-in');
                     play();
                  } else {
                     stop();
                  }
               });
            },
            { threshold: 0.3 }
         ).observe(section);
      } else {
         section.classList.add('is-in');
         play();
      }
   }

   // Numbers count up once, the first time they are seen.
   var counters = Array.prototype.slice.call(document.querySelectorAll('[data-count]'));
   if (!counters.length || reduce || !hasObserver) return;
   var format = function (el, value) {
      return (el.getAttribute('data-prefix') || '') + Math.round(value).toLocaleString('en-US') + (el.getAttribute('data-suffix') || '');
   };
   var run = function (el) {
      var target = parseFloat(el.getAttribute('data-count'));
      var start = null;
      var tick = function (now) {
         if (start === null) start = now;
         var t = Math.min(1, (now - start) / 1400);
         el.textContent = format(el, target * (1 - Math.pow(1 - t, 3)));
         if (t < 1) window.requestAnimationFrame(tick);
      };
      el.textContent = format(el, 0);
      window.requestAnimationFrame(tick);
   };
   var counterObserver = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            counterObserver.unobserve(entry.target);
            run(entry.target);
         });
      },
      { threshold: 0.6 }
   );
   counters.forEach(function (el) {
      counterObserver.observe(el);
   });
})();
