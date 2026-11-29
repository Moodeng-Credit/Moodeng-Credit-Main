// "Watch a loan happen": as the visitor scrolls, the phone moves through four real app screens and
// the matching step lights up (1, 2, 3, 4), with a finger tap on the screen before each change; tapping a step scrolls to it. Also counts the numbers block up when it scrolls into
// view (elements with data-count). Without JavaScript the first screen and the final numbers show.
// Loaded by both home pages.
(function () {
   var hasObserver = 'IntersectionObserver' in window;

   var section = document.querySelector('.flow');
   if (section) {
      var screens = Array.prototype.slice.call(section.querySelectorAll('.flow-phone img'));
      var steps = Array.prototype.slice.call(section.querySelectorAll('.flow-steps li'));
      var dots = Array.prototype.slice.call(section.querySelectorAll('.flow-dots i'));
      var index = 0;
      var show = function (next) {
         index = Math.max(0, Math.min(screens.length - 1, next));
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
      // Scrolling drives it: the section is stretched by a little under one screen per step and its
      // content sticks, so each stretch of scrolling moves to the next step.
      var inner = section.querySelector('.flow-inner');
      var header = document.querySelector('.site-head, .site-header, header');
      var travel = 0;
      var top = 84;
      var pending = -1;
      var tapTimer = 0;
      // Where the main button sits on each screenshot, from the top of the phone screen.
      var tapSpots = ['63%', '86%', '86%', '86%'];
      var phone = section.querySelector('.flow-phone');
      var tap = null;
      if (phone) {
         tap = document.createElement('span');
         tap.className = 'flow-tap';
         tap.setAttribute('aria-hidden', 'true');
         phone.appendChild(tap);
      }
      var measure = function () {
         section.style.height = '';
         top = (header ? Math.min(header.getBoundingClientRect().height, 120) : 64) + 12;
         section.style.setProperty('--flow-top', top + 'px');
         var stepLength = Math.round(window.innerHeight * 0.55);
         travel = stepLength * (screens.length - 1);
         section.style.height = section.offsetHeight + travel + 'px';
      };
      var sync = function () {
         if (!travel) return;
         var start = inner.offsetTop === undefined ? 0 : section.getBoundingClientRect().top + parseFloat(getComputedStyle(section).paddingTop) - top;
         var progress = Math.max(0, Math.min(1, -start / travel));
         var next = Math.min(screens.length - 1, Math.floor(progress * screens.length));
         if (next === index || next === pending) return;
         window.clearTimeout(tapTimer);
         pending = -1;
         if (next < index || !tap) return show(next);
         // Going forward: a finger taps the button on the screen first, then the next screen comes,
         // so the phone looks like someone is using it (as in MAKE by KBank's phone).
         pending = next;
         tap.style.top = tapSpots[index] || '80%';
         tap.classList.remove('is-tap');
         void tap.offsetWidth;
         tap.classList.add('is-tap');
         tapTimer = window.setTimeout(function () {
            pending = -1;
            show(next);
         }, 420);
      };
      steps.forEach(function (step, i) {
         var button = step.querySelector('button');
         if (!button) return;
         button.addEventListener('click', function () {
            var sectionTop = section.getBoundingClientRect().top + window.scrollY + parseFloat(getComputedStyle(section).paddingTop) - top;
            window.scrollTo({ top: sectionTop + (travel * (i + 0.5)) / screens.length, behavior: 'smooth' });
         });
      });
      section.classList.add('flow-scroll', 'is-in');
      show(0);
      measure();
      sync();
      var ticking = false;
      window.addEventListener(
         'scroll',
         function () {
            if (ticking) return;
            ticking = true;
            window.requestAnimationFrame(function () {
               ticking = false;
               sync();
            });
         },
         { passive: true }
      );
      window.addEventListener('resize', function () {
         measure();
         sync();
      });
      window.addEventListener('load', function () {
         measure();
         sync();
      });
   }

   // Numbers count up once, the first time they are seen.
   var counters = Array.prototype.slice.call(document.querySelectorAll('[data-count]'));
   if (!counters.length || !hasObserver) return;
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
