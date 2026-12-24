// /safe (2026-12-25). Two things, both described in learn-safe.css:
//  1. The three switches on the first screen. A tap (or a drag, or the space bar) slides the knob
//     part of the way, it springs back to off and the row gets a red "Never" stamp. The switch never
//     turns on, so aria-checked stays "false"; the result is said out loud in a live region.
//  2. The Messenger reminder types itself each time it comes on screen.
// The motion plays for everyone, on purpose.
(function () {
   var all = function (selector, root) {
      return Array.prototype.slice.call((root || document).querySelectorAll(selector));
   };

   // ---------- 1. The switches ----------
   var sheet = document.querySelector('[data-safe-sheet]');
   var live = document.querySelector('[data-safe-live]');
   var hint = document.querySelector('[data-safe-hint]');
   if (sheet) {
      var rows = all('[data-safe-row]', sheet);
      var touched = false;

      var say = function (words) {
         if (!live) return;
         live.textContent = '';
         window.setTimeout(function () {
            live.textContent = words;
         }, 60);
      };

      var slide = function (knob, frames, took) {
         if (!knob.animate) return null;
         if (knob.safeMove) knob.safeMove.cancel();
         knob.safeMove = knob.animate(frames, { duration: took, fill: 'none' });
         return knob.safeMove;
      };

      rows.forEach(function (row) {
         var button = row.querySelector('.safe-switch');
         var track = row.querySelector('.safe-track');
         var knob = row.querySelector('.safe-knob');
         var stamp = row.querySelector('.safe-stamp');
         var name = row.getAttribute('data-safe-row');
         var from = null; // where a drag began
         var at = 0; // how far the knob has been dragged
         var dragged = false;

         var room = function () {
            return track.clientWidth - knob.offsetWidth - knob.offsetLeft * 2;
         };

         var refuse = function (startAt) {
            var far = Math.max(startAt, room() * 0.72);
            var x = function (n) {
               return 'translateX(' + n.toFixed(1) + 'px)';
            };
            touched = true;
            slide(
               knob,
               [
                  { transform: x(startAt), easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
                  { transform: x(far), offset: 0.3 },
                  { transform: x(far - 2), offset: 0.36 },
                  { transform: x(far + 1.5), offset: 0.42 },
                  { transform: x(far - 1), offset: 0.48, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' },
                  { transform: x(-2.5), offset: 0.78 },
                  { transform: x(1.5), offset: 0.9 },
                  { transform: x(0) }
               ],
               560
            );
            // Press the stamp again, even if this row already has one.
            row.classList.remove('is-tried');
            void stamp.offsetWidth;
            row.classList.add('is-tried');
            if (sheet.animate) {
               sheet.animate(
                  [
                     { translate: '0 0', rotate: '0deg' },
                     { translate: '0 5px', rotate: '0.35deg', offset: 0.35 },
                     { translate: '0 -1px', rotate: '-0.1deg', offset: 0.7 },
                     { translate: '0 0', rotate: '0deg' }
                  ],
                  { duration: 260, delay: 540, easing: 'ease-out' }
               );
            }
            var left = rows.filter(function (other) {
               return !other.classList.contains('is-tried');
            }).length;
            if (hint) hint.textContent = left === rows.length ? hint.textContent : left === 1 ? 'Now the last one.' : 'Try the others.';
            var first = !left && !sheet.classList.contains('is-done');
            if (!left) sheet.classList.add('is-done');
            say(name + ': never. This switch does not turn on.' + (first ? ' You tried all three. They do not turn on. We never ask.' : ''));
         };

         button.addEventListener('pointerdown', function (event) {
            if (event.button) return;
            from = event.clientX;
            at = 0;
            dragged = false;
            if (knob.safeMove) knob.safeMove.cancel();
         });
         button.addEventListener('pointermove', function (event) {
            if (from === null) return;
            var moved = event.clientX - from;
            if (!dragged && Math.abs(moved) < 6) return;
            if (!dragged && button.setPointerCapture) button.setPointerCapture(event.pointerId);
            dragged = true;
            // It gets heavier the further it goes, and stops short of "on".
            var most = room() * 0.8;
            at = moved <= 0 ? 0 : most * (1 - Math.exp(-moved / most));
            knob.style.transform = 'translateX(' + at.toFixed(1) + 'px)';
         });
         var drop = function (event) {
            if (from === null) return;
            from = null;
            knob.style.transform = '';
            if (!dragged) return;
            if (event.type === 'pointerup' && at > 4) refuse(at);
            window.setTimeout(function () {
               dragged = false;
            }, 60);
         };
         button.addEventListener('pointerup', drop);
         button.addEventListener('pointercancel', drop);
         button.addEventListener('click', function () {
            if (dragged) return; // the drag has already answered
            refuse(0);
         });
      });

      // Until the first tap, the first knob gives a small nudge now and then: this one moves.
      window.setInterval(function () {
         if (touched || document.hidden || !sheet.closest('.is-in')) return;
         slide(
            rows[0].querySelector('.safe-knob'),
            [
               { transform: 'translateX(0)', easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
               { transform: 'translateX(9px)', offset: 0.35, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' },
               { transform: 'translateX(0)', offset: 0.62 },
               { transform: 'translateX(4px)', offset: 0.78 },
               { transform: 'translateX(0)' }
            ],
            760
         );
      }, 2600);
   }

   // ---------- 2. The reminder ----------
   all('[data-safe-chat]').forEach(function (chat) {
      var bubble = chat.querySelector('[data-safe-type]');
      var words = bubble.textContent;
      var timers = [];
      var shown = document.createElement('span');
      var rest = document.createElement('span'); // still there, only invisible: no line jumps
      rest.className = 'is-rest';

      var stop = function () {
         timers.forEach(window.clearTimeout);
         timers = [];
      };
      var put = function (n) {
         shown.textContent = words.slice(0, n);
         rest.textContent = words.slice(n);
      };
      var later = function (run, wait) {
         timers.push(window.setTimeout(run, wait));
      };
      var type = function (n) {
         put(n);
         if (n >= words.length) {
            chat.classList.remove('is-typing');
            return;
         }
         var mark = words.charAt(n - 1);
         later(
            function () {
               type(n + 1);
            },
            mark === '!' || mark === '.' ? (words.charAt(n) === ' ' ? 260 : 26) : 26
         );
      };

      chat.addEventListener('lm:in', function () {
         stop();
         if (shown.parentNode !== bubble) {
            bubble.textContent = '';
            bubble.appendChild(shown);
            bubble.appendChild(rest);
         }
         put(0);
         chat.classList.add('is-dots');
         later(function () {
            chat.classList.remove('is-dots');
            chat.classList.add('is-typing');
            type(1);
         }, 1100);
      });
      chat.addEventListener('lm:out', function () {
         stop();
         chat.classList.remove('is-dots', 'is-typing');
         put(words.length);
      });
   });
})();
