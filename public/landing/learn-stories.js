// /stories (2026-12-25): the prints on the line swing. Each print is a small pendulum: dragging the
// strip, brushing past it with the mouse or pulling one sideways pushes it, and it settles by itself.
// Without this script the prints simply hang still, the strip still scrolls, and every link works.
(function () {
   var wall = document.querySelector('[data-st-wall]');
   if (!wall) return;
   var prints = Array.prototype.slice.call(wall.querySelectorAll('.st-hang')).map(function (node, i) {
      return { node: node, a: 0, v: 0, rest: 0, pull: 46 - i * 3 };
   });
   var frame = 0;
   var last = 0;
   var held = null;
   var moved = 0;
   var limit = function (n, max) {
      return Math.max(-max, Math.min(max, n));
   };

   var tick = function (now) {
      var dt = Math.min(0.032, (now - last) / 1000 || 0.016);
      last = now;
      var busy = !!held;
      prints.forEach(function (print) {
         print.v += (-print.pull * (print.a - print.rest) - 3.1 * print.v) * dt;
         print.v = limit(print.v, 80);
         print.a = limit(print.a + print.v * dt, 13);
         if (Math.abs(print.a - print.rest) > 0.03 || Math.abs(print.v) > 0.2) busy = true;
         else if (!held) print.a = print.v = 0;
         print.node.style.setProperty('--a', print.a.toFixed(3) + 'deg');
      });
      frame = busy ? window.requestAnimationFrame(tick) : 0;
   };
   var wake = function () {
      if (frame) return;
      last = window.performance.now();
      frame = window.requestAnimationFrame(tick);
   };
   var push = function (print, by) {
      print.v += by;
      wake();
   };

   // Just hung up: they swing a little each time the first screen comes back.
   var hero = wall.closest('[data-lm-watch]');
   var hang = function () {
      prints.forEach(function (print, i) {
         push(print, i % 2 ? -22 - i * 3 : 26);
      });
   };
   if (hero) hero.addEventListener('lm:in', hang);
   if (hero && hero.classList.contains('is-in')) hang();

   // A phone drags the strip itself: the prints trail behind the thumb.
   var lastLeft = wall.scrollLeft;
   wall.addEventListener(
      'scroll',
      function () {
         var by = wall.scrollLeft - lastLeft;
         lastLeft = wall.scrollLeft;
         prints.forEach(function (print, i) {
            push(print, limit(-by * 0.8, 9 + i * 1.5));
         });
      },
      { passive: true }
   );

   var indexOf = function (target) {
      for (var i = 0; i < prints.length; i++) if (prints[i].node.contains(target)) return i;
      return -1;
   };

   // A mouse can pull a print (all four fit) or drag the strip (they do not).
   wall.addEventListener('pointerdown', function (event) {
      moved = 0;
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      var at = indexOf(event.target);
      if (at < 0) return;
      held = { at: at, x: event.clientX, last: event.clientX, slides: wall.scrollWidth - wall.clientWidth > 4 };
      wall.classList.add('is-held');
      if (held.slides) wall.style.scrollSnapType = 'none';
      wake();
   });
   window.addEventListener('pointermove', function (event) {
      if (event.pointerType !== 'mouse') return;
      if (!held) {
         var over = wall.contains(event.target) ? indexOf(event.target) : -1;
         if (over >= 0 && event.movementX) push(prints[over], limit(-event.movementX * 0.55, 9));
         return;
      }
      var by = event.clientX - held.last;
      held.last = event.clientX;
      moved = Math.max(moved, Math.abs(event.clientX - held.x));
      if (held.slides) {
         wall.scrollLeft -= by;
         return;
      }
      var angle = limit((held.x - event.clientX) * 0.11, 13);
      prints.forEach(function (print, i) {
         print.rest = angle * Math.pow(0.3, Math.abs(i - held.at));
      });
   });
   var drop = function () {
      if (!held) return;
      held = null;
      wall.classList.remove('is-held');
      wall.style.scrollSnapType = '';
      prints.forEach(function (print) {
         print.rest = 0;
      });
      wake();
   };
   window.addEventListener('pointerup', drop);
   window.addEventListener('pointercancel', drop);
   window.addEventListener('blur', drop);
   wall.addEventListener('dragstart', function (event) {
      event.preventDefault();
   });
   // Letting go after a pull is not a tap: do not open the video.
   wall.addEventListener(
      'click',
      function (event) {
         if (moved < 7) return;
         moved = 0;
         event.preventDefault();
         event.stopPropagation();
      },
      true
   );
})();
