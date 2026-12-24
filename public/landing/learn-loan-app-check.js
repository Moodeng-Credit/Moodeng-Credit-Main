// /loan-app-check (2026-12-25). Two things the reader works: the clipboard and the bin.
// Loaded after learn.js. Nothing here checks prefers-reduced-motion: the motion plays for everyone.
(function () {
   var doc = document.documentElement;
   var all = function (selector, root) {
      return Array.prototype.slice.call((root || document).querySelectorAll(selector));
   };

   /* ---------- The clipboard ----------
      A slip turns over when it has come up to 64% of the screen, or when it is tapped. The first one
      turns as soon as it is in sight, so the first screen shows what this is. A slip the
      reader turned by hand stays the way they left it. Once the board has fully left the screen it is
      put back face down, so it plays again. */
   var board = document.querySelector('[data-lac-board]');
   if (board) {
      window.lacBoard = true;
      doc.classList.add('lac-ready');
      var count = board.querySelector('[data-lac-count]');
      var minis = all('.lac-tally li', board);
      var bar = document.querySelector('.lm-top');
      var waiting = [];
      var timer = 0;

      var rows = all('[data-lac-row]', board).map(function (el, i) {
         var row = { el: el, slip: el.querySelector('.lac-slip'), open: false, held: false };
         var hit = document.createElement('button');
         hit.type = 'button';
         hit.className = 'lac-hit';
         hit.setAttribute('aria-controls', 'lac-a' + (i + 1));
         hit.setAttribute('aria-label', 'Our answer to question ' + (i + 1));
         hit.addEventListener('click', function () {
            row.held = true;
            turn(row, !row.open);
         });
         row.hit = hit;
         row.slip.insertBefore(hit, row.slip.firstChild);
         return row;
      });

      var turn = function (row, open) {
         row.open = open;
         row.el.classList.toggle('is-open', open);
         row.hit.setAttribute('aria-expanded', String(open));
         var done = rows.filter(function (r) {
            return r.open;
         }).length;
         count.textContent = String(done);
         minis.forEach(function (mini, i) {
            mini.classList.toggle('is-on', i < done);
         });
      };

      // One at a time, so two slips that arrive together still turn one after the other.
      var next = function () {
         timer = 0;
         var row = waiting.shift();
         if (!row) return;
         if (!row.open && !row.held) turn(row, true);
         if (waiting.length) timer = window.setTimeout(next, 420);
      };
      var look = function () {
         rows.forEach(function (row, i) {
            if (row.open || row.held || waiting.indexOf(row) > -1) return;
            if (row.slip.getBoundingClientRect().top < window.innerHeight * (i ? 0.64 : 0.9)) waiting.push(row);
         });
         if (waiting.length && !timer) timer = window.setTimeout(next, 260);
      };
      var putBack = function () {
         window.clearTimeout(timer);
         timer = 0;
         waiting = [];
         board.classList.add('is-quiet');
         rows.forEach(function (row) {
            row.held = false;
            turn(row, false);
         });
         void board.offsetWidth;
         board.classList.remove('is-quiet');
      };

      var fit = function () {
         if (bar) board.parentNode.style.setProperty('--lac-top', bar.offsetHeight + 'px');
      };
      fit();
      putBack();
      var seen = false;
      window.addEventListener('scroll', function () { if (seen) look(); }, { passive: true });
      window.addEventListener('resize', function () { fit(); if (seen) look(); });
      if ('IntersectionObserver' in window) {
         new IntersectionObserver(function (entries) {
            var now = entries[entries.length - 1].isIntersecting;
            if (now && !seen) {
               seen = true;
               window.setTimeout(look, 450);
            } else if (!now && seen) {
               seen = false;
               putBack();
            }
         }).observe(board);
      } else {
         rows.forEach(function (row) { turn(row, true); });
      }
   }

   /* ---------- The bin ----------
      Drag a paper over the bin and let go, tap it, or press Enter on it. On a phone a swipe that starts
      on a paper and goes up still scrolls the page. */
   var bin = document.querySelector('[data-lac-bin]');
   if (bin && 'animate' in Element.prototype) {
      var target = bin.querySelector('[data-lac-target]');
      var hint = bin.querySelector('[data-lac-hint]');
      var say = bin.querySelector('[data-lac-done]');
      var left = 0;
      var round = 0;
      var inAir = 0;
      hint.hidden = false;

      var lid = function (up) {
         bin.classList.toggle('is-lid-up', up);
      };
      var spot = function (chip) {
         // Where the paper is lying (without its drag) and where the mouth of the bin is, from there.
         var held = chip.style.transform;
         chip.style.transform = 'none';
         var a = chip.getBoundingClientRect();
         chip.style.transform = held;
         var b = target.getBoundingClientRect();
         return { x: b.left + b.width / 2 - (a.left + a.width / 2), y: b.top + b.height * 0.35 - (a.top + a.height / 2), w: b.width, h: b.height, size: a.width };
      };
      var at = function (x, y, turnBy, size) {
         return 'translate(' + x + 'px,' + y + 'px) rotate(' + turnBy + 'deg) scale(' + size + ')';
      };

      var chips = all('[data-lac-chip]', bin).map(function (el, i) {
         var chip = { el: el, x: 0, y: 0, gone: false, lean: [-3, 2.4, -1.6][i] || 0, swing: [-16, 13, -11][i] || 10 };
         left++;

         var toss = function (byKey) {
            if (chip.gone) return;
            chip.gone = true;
            bin.classList.add('is-used');
            var mine = round;
            var to = spot(el);
            var small = Math.min(0.62, (to.w * 0.66) / to.size);
            var over = Math.min(to.y - to.h * 0.3, chip.y);
            inAir++;
            lid(true);
            el.classList.add('is-held');
            var near = Math.abs(chip.x - to.x) < to.w * 0.6 && Math.abs(chip.y - to.y) < to.h * 0.7;
            var fly = el.animate(
               [{ transform: at(chip.x, chip.y, chip.lean, 1) }, { transform: at(to.x, near ? to.y - to.h * 0.3 : over, chip.swing, small) }],
               { duration: near ? 220 : 460, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', fill: 'forwards' }
            );
            fly.onfinish = function () {
               if (mine !== round) return;
               el.classList.remove('is-held');
               el.classList.add('is-falling');
               var fall = el.animate(
                  [{ transform: at(to.x, near ? to.y - to.h * 0.3 : over, chip.swing, small) }, { transform: at(to.x, to.y + to.h * 0.34, chip.swing * -0.6, small * 0.86) }],
                  { duration: 300, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)', fill: 'forwards' }
               );
               fall.onfinish = function () {
                  if (mine !== round) return;
                  el.classList.add('is-gone');
                  fly.cancel();
                  fall.cancel();
                  inAir--;
                  left--;
                  if (!inAir) lid(false);
                  bin.classList.remove('is-shaking');
                  void bin.offsetWidth;
                  bin.classList.add('is-shaking');
                  if (!left) {
                     bin.classList.add('is-full');
                     say.textContent = 'Done with those.';
                     say.classList.add('is-on');
                  } else if (byKey) {
                     var rest = chips.filter(function (c) { return !c.gone; })[0];
                     if (rest) rest.el.focus();
                  }
               };
            };
         };

         var start = null;
         var dragged = false;
         var drop = function (event) {
            if (!start || event.pointerId !== start.id) return;
            start = null;
            if (!dragged) return;
            var to = spot(el);
            var close = Math.abs(chip.x - to.x) < to.w * 0.75 && chip.y > to.y - to.h * 0.75;
            if (close && event.type === 'pointerup') return toss(false);
            var from = at(chip.x, chip.y, chip.lean, 1.04);
            chip.x = chip.y = 0;
            el.style.transform = '';
            el.classList.remove('is-held');
            if (!inAir) lid(false);
            el.animate([{ transform: from }, { transform: at(0, 0, chip.lean, 1) }], { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
         };
         el.addEventListener('pointerdown', function (event) {
            if (chip.gone || event.button) return;
            start = { id: event.pointerId, x: event.clientX, y: event.clientY };
            dragged = false;
         });
         el.addEventListener('pointermove', function (event) {
            if (!start || event.pointerId !== start.id) return;
            var dx = event.clientX - start.x;
            var dy = event.clientY - start.y;
            if (!dragged) {
               if (Math.abs(dx) + Math.abs(dy) < 7) return;
               dragged = true;
               el.setPointerCapture(event.pointerId);
               el.classList.add('is-held');
               bin.classList.add('is-used');
            }
            chip.x = dx;
            chip.y = dy;
            el.style.transform = at(dx, dy, chip.lean, 1.04);
            var to = spot(el);
            lid(inAir > 0 || (Math.abs(dx - to.x) < to.w && dy > to.y - to.h * 1.1));
         });
         el.addEventListener('pointerup', drop);
         el.addEventListener('pointercancel', drop);
         el.addEventListener('dragstart', function (event) { event.preventDefault(); });
         // Fingers: the first move decides. Up means "scroll the page"; anything else moves the paper.
         var finger = null;
         el.addEventListener('touchstart', function (event) {
            finger = { x: event.touches[0].clientX, y: event.touches[0].clientY, scroll: null };
         }, { passive: true });
         el.addEventListener('touchmove', function (event) {
            if (!finger) return;
            if (finger.scroll === null) {
               var dx = event.touches[0].clientX - finger.x;
               var dy = event.touches[0].clientY - finger.y;
               finger.scroll = dy < 0 && Math.abs(dy) > Math.abs(dx);
            }
            if (!finger.scroll && event.cancelable) event.preventDefault();
         }, { passive: false });
         el.addEventListener('click', function (event) {
            if (dragged) { dragged = false; return; }
            toss(event.detail === 0);
         });
         return chip;
      });

      // Off the screen: everything comes back, ready to throw again.
      bin.addEventListener('lm:out', function () {
         round++;
         inAir = 0;
         left = chips.length;
         lid(false);
         bin.classList.remove('is-used', 'is-shaking', 'is-full');
         say.textContent = '';
         say.classList.remove('is-on');
         chips.forEach(function (chip) {
            chip.gone = false;
            chip.x = chip.y = 0;
            chip.el.style.transform = '';
            chip.el.classList.remove('is-held', 'is-falling', 'is-gone');
            chip.el.getAnimations().forEach(function (a) { a.cancel(); });
         });
      });
   }
})();
