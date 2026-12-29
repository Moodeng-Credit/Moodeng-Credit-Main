// "How it works": five cards, one step each. Scrolling moves through them (the section sticks), and
// so do the arrows, the dots' neighbours (tapping a faded card) and the keyboard. Inside each card
// the phone screen does something: a reason is typed into the loan form, a finger taps, a second
// screen arrives, confetti falls. Without JavaScript the first card shows and the rest can be
// swiped to. Loaded by both home pages.
(function () {
   var section = document.querySelector('.flow');
   if (!section) return;
   var track = section.querySelector('.flow-track');
   var cards = Array.prototype.slice.call(section.querySelectorAll('.flow-card'));
   var dots = Array.prototype.slice.call(section.querySelectorAll('.flow-dots i'));
   var prev = section.querySelector('[data-flow-prev]');
   var next = section.querySelector('[data-flow-next]');
   var inner = section.querySelector('.flow-inner');
   if (!track || !cards.length || !inner) return;
   var index = -1;
   var timers = [];
   var later = function (fn, ms) {
      timers.push(window.setTimeout(fn, ms));
   };
   var clearTimers = function () {
      timers.forEach(function (id) {
         window.clearTimeout(id);
         window.clearInterval(id);
      });
      timers = [];
   };

   var confetti = function (phone) {
      var colors = ['#ffd43b', '#5b21d6', '#17a34a', '#ff7a59', '#35b5ff'];
      var box = document.createElement('span');
      box.className = 'flow-confetti';
      box.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < 26; i++) {
         var bit = document.createElement('i');
         bit.style.left = 4 + ((i * 37) % 92) + '%';
         bit.style.background = colors[i % colors.length];
         bit.style.animationDelay = ((i * 53) % 400) + 'ms';
         bit.style.setProperty('--spin', (i % 2 ? 1 : -1) * (200 + ((i * 67) % 400)) + 'deg');
         bit.style.setProperty('--sway', ((i * 29) % 60) - 30 + 'px');
         box.appendChild(bit);
      }
      phone.appendChild(box);
   };
   var tap = function (phone, top) {
      var dot = phone.querySelector('.flow-tap');
      if (!dot) {
         dot = document.createElement('span');
         dot.className = 'flow-tap';
         dot.setAttribute('aria-hidden', 'true');
         phone.appendChild(dot);
      }
      dot.style.top = top;
      dot.classList.remove('is-tap');
      void dot.offsetWidth;
      dot.classList.add('is-tap');
   };
   var reset = function (card) {
      var phone = card.querySelector('.flow-phone');
      if (!phone) return;
      Array.prototype.forEach.call(phone.querySelectorAll('img'), function (img, i) {
         img.classList.toggle('is-on', i === 0);
      });
      Array.prototype.forEach.call(phone.querySelectorAll('.flow-confetti'), function (el) {
         el.remove();
      });
      phone.classList.remove('is-switched');
      var typed = phone.querySelector('[data-flow-type]');
      if (typed) typed.textContent = '';
   };
   // What happens on the phone of the card that just became current.
   var play = function (card) {
      var phone = card.querySelector('.flow-phone');
      if (!phone) return;
      var screens = Array.prototype.slice.call(phone.querySelectorAll('img'));
      var typed = phone.querySelector('[data-flow-type]');
      var wait = 700;
      if (typed) {
         var text = typed.getAttribute('data-flow-type');
         var at = 0;
         later(function () {
            var id = window.setInterval(function () {
               at += 1;
               typed.textContent = text.slice(0, at);
               if (at >= text.length) window.clearInterval(id);
            }, 50);
            timers.push(id);
         }, wait);
         wait += text.length * 50 + 500;
      }
      var tapAt = phone.getAttribute('data-flow-tap');
      if (tapAt) {
         later(function () {
            tap(phone, tapAt);
         }, wait + 500);
         wait += 950;
      }
      if (screens.length > 1) {
         later(function () {
            screens[0].classList.remove('is-on');
            screens[1].classList.add('is-on');
            phone.classList.add('is-switched');
            if (screens[1].hasAttribute('data-flow-party')) confetti(phone);
         }, wait);
      }
   };
   var show = function (to) {
      to = Math.max(0, Math.min(cards.length - 1, to));
      if (to === index) return;
      clearTimers();
      if (index >= 0) reset(cards[index]);
      index = to;
      track.style.setProperty('--i', index);
      cards.forEach(function (card, i) {
         card.classList.toggle('is-on', i === index);
         card.setAttribute('aria-hidden', i === index ? 'false' : 'true');
      });
      dots.forEach(function (dot, i) {
         dot.classList.toggle('is-on', i === index);
      });
      if (prev) prev.disabled = index === 0;
      if (next) next.disabled = index === cards.length - 1;
      if (visible) play(cards[index]);
   };

   // Scrolling drives it: the section is stretched by a bit under half a screen per step and its
   // content sticks, so each stretch of scrolling moves one card along.
   var header = document.querySelector('.site-head, .site-header, header');
   var travel = 0;
   var top = 84;
   var visible = false;
   var measure = function () {
      section.style.height = '';
      // Sit in the middle of the screen while it sticks, so a tall window has even space above and
      // below instead of one large gap underneath (George, 2026-11-30); never under the header.
      var under = (header ? Math.min(header.getBoundingClientRect().height, 120) : 64) + 12;
      top = Math.max(under, Math.round((window.innerHeight - inner.offsetHeight) / 2));
      section.style.setProperty('--flow-top', top + 'px');
      travel = Math.round(window.innerHeight * 0.45) * (cards.length - 1);
      section.style.height = section.offsetHeight + travel + 'px';
   };
   var startOffset = function () {
      return section.getBoundingClientRect().top + parseFloat(getComputedStyle(section).paddingTop) - top;
   };
   var sync = function () {
      if (!travel) return;
      var progress = Math.max(0, Math.min(1, -startOffset() / travel));
      show(Math.min(cards.length - 1, Math.floor(progress * cards.length)));
   };
   var go = function (to) {
      to = Math.max(0, Math.min(cards.length - 1, to));
      window.scrollTo({ top: window.scrollY + startOffset() + (travel * (to + 0.5)) / cards.length, behavior: 'smooth' });
   };
   if (prev) prev.addEventListener('click', function () { go(index - 1); });
   if (next) next.addEventListener('click', function () { go(index + 1); });
   cards.forEach(function (card, i) {
      card.addEventListener('click', function () {
         if (i !== index) go(i);
      });
   });

   section.classList.add('flow-scroll', 'flow-ready');
   measure();
   show(0);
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
   var remeasure = function () {
      measure();
      sync();
   };
   window.addEventListener('resize', remeasure);
   window.addEventListener('load', remeasure);
   // The fonts can arrive after that, and a line may then wrap differently.
   if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', remeasure);
   // The phone only plays while it is on screen, and starts over when it comes back.
   if ('IntersectionObserver' in window) {
      new IntersectionObserver(
         function (entries) {
            entries.forEach(function (entry) {
               var now = entry.isIntersecting && entry.intersectionRatio >= 0.4;
               if (now === visible && entry.isIntersecting) return;
               if (!entry.isIntersecting) {
                  visible = false;
                  clearTimers();
                  if (index >= 0) reset(cards[index]);
               } else if (now && !visible) {
                  visible = true;
                  if (index >= 0) play(cards[index]);
               }
            });
         },
         { threshold: [0, 0.4] }
      ).observe(inner);
   } else {
      visible = true;
      play(cards[0]);
   }
})();
