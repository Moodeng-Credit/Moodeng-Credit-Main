// "Watch a loan happen": as the visitor scrolls, the phone moves through seven real app screens, from sign-up to paying back, and
// the matching step lights up (1 to 7), with a finger tap on the screen before each change; tapping a step scrolls to it. Also counts the numbers block up when it scrolls into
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
      // On the loan form screen a reason gets typed into the form, letter by letter, and starts again
      // each time that screen comes back.
      var typeTarget = section.querySelector('[data-flow-type]');
      var typeText = 'Electric bill is due before my salary comes.';
      var typeTimer = 0;
      var typeAt = 0;
      var typeIndex = screens.findIndex(function (el) {
         return el.hasAttribute('data-flow-typing');
      });
      var typing = function (on) {
         if (!typeTarget) return;
         window.clearInterval(typeTimer);
         typeTarget.parentNode.parentNode.classList.toggle('is-typing', on);
         if (!on) return;
         typeAt = 0;
         typeTarget.textContent = '';
         typeTimer = window.setInterval(function () {
            typeAt += 1;
            typeTarget.textContent = typeText.slice(0, typeAt);
            if (typeAt >= typeText.length) window.clearInterval(typeTimer);
         }, 55);
      };
      // Confetti inside the phone on the two happy screens (approved, paid).
      var partyColors = ['#ffd43b', '#5b21d6', '#17a34a', '#ff7a59', '#35b5ff'];
      var party = function (on) {
         var phoneEl = section.querySelector('.flow-phone');
         var old = phoneEl && phoneEl.querySelector('.flow-confetti');
         if (old) old.remove();
         if (!on || !phoneEl) return;
         var box = document.createElement('span');
         box.className = 'flow-confetti';
         box.setAttribute('aria-hidden', 'true');
         for (var i = 0; i < 26; i++) {
            var bit = document.createElement('i');
            bit.style.left = 4 + ((i * 37) % 92) + '%';
            bit.style.background = partyColors[i % partyColors.length];
            bit.style.animationDelay = ((i * 53) % 400) + 'ms';
            bit.style.setProperty('--spin', ((i % 2 ? 1 : -1) * (200 + ((i * 67) % 400))) + 'deg');
            bit.style.setProperty('--sway', (((i * 29) % 60) - 30) + 'px');
            box.appendChild(bit);
         }
         phoneEl.appendChild(box);
      };
      var show = function (next) {
         var before = index;
         index = Math.max(0, Math.min(screens.length - 1, next));
         party(screens[index].hasAttribute('data-flow-party') && index !== before);
         if (index !== typeIndex) typing(false);
         else if (before !== typeIndex) typing(true);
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
      var tapSpots = ['75%', '86%', '13%', '93%', '63%', '86%', '86%'];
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
         var stepLength = Math.round(window.innerHeight * 0.42);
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
      // Start typing when the phone is first seen, and again whenever it comes back into view.
      if (hasObserver && typeTarget) {
         new IntersectionObserver(
            function (entries) {
               entries.forEach(function (entry) {
                  if (!entry.isIntersecting) typing(false);
                  else if (entry.intersectionRatio >= 0.6 && index === typeIndex && !typeTarget.parentNode.parentNode.classList.contains('is-typing')) typing(true);
               });
            },
            { threshold: [0, 0.6] }
         ).observe(typeTarget.parentNode.parentNode);
      }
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
