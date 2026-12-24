// /the-loan (2026-12-25). The first screen: drag the date, and $16.50 does not move.
//  - The rail is a real <input type="range"> from day 7 to day 40, so touch and keyboard work.
//  - On every new day: the calendar leaf tears off, the days change, the ticket swings on its pin.
//  - The number is turned back by the same angle around the same pin, so it stays exactly still.
//  - On letting go: the yellow stamp lands and a small count says how often each one moved.
// Until the reader touches it, the rail moves once by itself each time the ticket comes on screen.
// The motion plays for everyone, on purpose.
(function () {
   var hero = document.querySelector('[data-tl]');
   if (!hero) return;
   var get = function (name) {
      return hero.querySelector('[data-tl-' + name + ']');
   };
   var input = hero.querySelector('.tl-range');
   var ticket = get('ticket');
   var number = get('num');
   var stamp = get('stamp');
   var leaf = get('leaf');
   var month = get('month');
   var day = get('day');
   var week = get('week');
   var rail = get('rail');
   var bubble = get('bubble');
   var say = get('say');
   var tally = get('tally');
   var live = get('live');
   if (!input || !ticket || !number || !leaf) return;

   var MONTHS = 'January February March April May June July August September October November December'.split(' ');
   var DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
   var MIN = Number(input.min);
   var MAX = Number(input.max);
   var shown = Number(input.value);
   var touched = false;
   var moves = 0;
   var movedFrom = shown;

   var dueOn = function (days) {
      var now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
   };

   // ---- The ticket swings on its pin ----
   var angle = 0;
   var speed = 0;
   var swinging = 0;
   var last = 0;
   var pinTheNumber = function () {
      // The pin, measured from the number's own corner, so both turn around the same point.
      var x = 0;
      var y = 0;
      for (var node = number; node && node !== ticket; node = node.offsetParent) {
         x += node.offsetLeft;
         y += node.offsetTop;
      }
      number.style.setProperty('--px', ticket.offsetWidth / 2 - x + 'px');
      number.style.setProperty('--py', 12 - y + 'px');
   };
   var swing = function (now) {
      var dt = Math.min(0.032, (now - last) / 1000 || 0.016);
      last = now;
      speed += (-95 * angle - 6.2 * speed) * dt;
      angle += speed * dt;
      if (Math.abs(angle) < 0.01 && Math.abs(speed) < 0.05) {
         angle = 0;
         speed = 0;
         swinging = 0;
         ticket.style.setProperty('--sway', '0');
         return;
      }
      ticket.style.setProperty('--sway', angle.toFixed(3));
      swinging = window.requestAnimationFrame(swing);
   };
   var push = function (by) {
      var most = window.innerWidth < 1024 ? 26 : 15;
      speed = Math.max(-most, Math.min(most, speed - by * (most / 5)));
      if (swinging) return;
      last = performance.now();
      swinging = window.requestAnimationFrame(swing);
   };

   // ---- The calendar leaf tears off ----
   var lastTear = 0;
   var tear = function (by) {
      var now = performance.now();
      if (now - lastTear < 70 || leaf.querySelectorAll('.is-torn').length > 5) return;
      lastTear = now;
      var old = leaf.querySelector('.tl-leaf-page').cloneNode(true);
      old.classList.add('is-torn');
      old.querySelectorAll('*').forEach(function (node) {
         Array.prototype.slice.call(node.attributes).forEach(function (attr) {
            node.removeAttribute(attr.name);
         });
      });
      leaf.appendChild(old);
      if (!old.animate) {
         old.remove();
         return;
      }
      var side = by > 0 ? -1 : 1;
      var far = 40 + Math.random() * 70;
      var turn = 14 + Math.random() * 26;
      old.animate(
         [
            { transform: 'none', opacity: 1, easing: 'cubic-bezier(0.3, 0, 0.6, 1)' },
            { transform: 'translate(' + side * 6 + 'px, -10px) rotateX(48deg)', opacity: 1, offset: 0.28, easing: 'cubic-bezier(0.4, 0, 0.9, 0.7)' },
            { transform: 'translate(' + side * far + 'px, 170px) rotateX(10deg) rotate(' + side * turn + 'deg)', opacity: 0 }
         ],
         { duration: 640 }
      ).onfinish = function () {
         old.remove();
      };
   };

   var paint = function (days) {
      var date = dueOn(days);
      month.textContent = MONTHS[date.getMonth()];
      day.textContent = date.getDate();
      week.textContent = DAYS[date.getDay()];
      bubble.textContent = 'In ' + days + ' days';
      rail.style.setProperty('--f', ((days - MIN) / (MAX - MIN)).toFixed(4));
      input.setAttribute('aria-valuetext', 'In ' + days + ' days, ' + DAYS[date.getDay()] + ', ' + MONTHS[date.getMonth()] + ' ' + date.getDate());
   };
   var show = function (days) {
      if (days === shown) return;
      var by = days - shown;
      shown = days;
      tear(by);
      paint(days);
      push(by);
   };
   var words = function (bold, plain) {
      say.textContent = bold;
      tally.textContent = plain;
   };

   // ---- The stamp ----
   var land = function () {
      ticket.classList.remove('is-idle', 'is-moving');
      if (!stamp.animate) return;
      stamp.animate(
         [
            { opacity: 0, transform: 'rotate(-16deg) scale(2.1)', easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
            { opacity: 1, transform: 'rotate(0deg) scale(0.9)', offset: 0.5, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
            { opacity: 1, transform: 'none' }
         ],
         { duration: 420 }
      );
      push(1.4);
   };
   var lift = function () {
      ticket.classList.remove('is-idle');
      ticket.classList.add('is-moving');
   };
   var times = function (n) {
      return n === 1 ? '1 time' : n + ' times';
   };

   // ---- The reader drags ----
   var landing = 0;
   input.addEventListener('input', function () {
      stopDemo();
      touched = true;
      window.clearTimeout(landing);
      if (!ticket.classList.contains('is-moving')) {
         lift();
         words('Not moving.', 'Let go to see.');
      }
      show(Number(input.value));
   });
   input.addEventListener('change', function () {
      window.clearTimeout(landing);
      landing = window.setTimeout(function () {
         if (shown !== movedFrom) moves += 1;
         movedFrom = shown;
         words('Still $16.50.', moves ? 'Date moved ' + times(moves) + '. Number moved 0.' : 'The same on any date you pick.');
         live.textContent = input.getAttribute('aria-valuetext') + '. You still pay back $16.50.';
         land();
      }, 130);
   });
   ['pointerdown', 'touchstart', 'keydown'].forEach(function (name) {
      input.addEventListener(
         name,
         function () {
            stopDemo();
         },
         { passive: true }
      );
   });

   // ---- One pass by itself, so the idea shows before anyone touches it ----
   var PATH = [
      [0, 30],
      [650, 40],
      [1750, 9],
      [2600, 24]
   ];
   var demo = 0;
   var demoWait = 0;
   var stopDemo = function () {
      window.clearTimeout(demoWait);
      if (!demo) return;
      window.cancelAnimationFrame(demo);
      demo = 0;
      movedFrom = shown;
      ticket.classList.remove('is-moving');
      ticket.classList.add('is-idle');
      words('Drag the date.', 'Try to make $16.50 move.');
   };
   var ease = function (t) {
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
   };
   var runDemo = function () {
      lift();
      words('The date moves.', 'The number does not.');
      var start = performance.now();
      var from = shown;
      var frame = function (now) {
         var t = now - start;
         var i = 1;
         while (i < PATH.length - 1 && t > PATH[i][0]) i++;
         var a = PATH[i - 1];
         var b = PATH[i];
         var part = ease(Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))));
         var at = i === 1 ? from : a[1];
         var days = Math.round(at + (b[1] - at) * part);
         input.value = days;
         show(days);
         if (t < PATH[PATH.length - 1][0]) {
            demo = window.requestAnimationFrame(frame);
            return;
         }
         demo = 0;
         movedFrom = shown;
         words('Still $16.50.', 'Now you try. Drag the date.');
         land();
      };
      demo = window.requestAnimationFrame(frame);
   };
   var comeIn = function () {
      pinTheNumber();
      if (touched) {
         land();
         return;
      }
      window.clearTimeout(demoWait);
      demoWait = window.setTimeout(runDemo, 700);
   };
   hero.addEventListener('lm:in', comeIn);
   hero.addEventListener('lm:out', stopDemo);

   ticket.classList.add('is-idle');
   words('Drag the date.', 'Try to make $16.50 move.');
   paint(shown);
   pinTheNumber();
   window.addEventListener('resize', pinTheNumber);
   if (document.fonts && document.fonts.ready) document.fonts.ready.then(pinTheNumber);
   if (hero.classList.contains('is-in')) comeIn();
})();
