// /sideline (see learn-sideline.css).
//  1. The real borrower's video plays muted while it is on screen, and pauses once it has left.
//  2. The notepad: three numbers go in, the sum is written out, for every pack and for only half.
//     The sample numbers are already worked out in the HTML, so the page is right without this file.
// The motion plays for everyone, on purpose.
(function () {
   var video = document.querySelector('.sl-story video[data-src]');
   if (video) {
      var play = function () {
         if (!video.getAttribute('src')) video.setAttribute('src', video.getAttribute('data-src'));
         var played = video.play();
         if (played && played.catch) played.catch(function () {});
      };
      if (!('IntersectionObserver' in window)) play();
      else
         new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
               if (entry.isIntersecting) play();
               else if (video.getAttribute('src')) video.pause();
            });
         }).observe(video);
   }

   // The sum and the day sheet are drawn again each time they come on screen. They are blank only
   // from their first pixel on screen until learn.js adds .is-in, so nothing is hidden for a reader
   // (or a picture of the whole page) that has not got there yet.
   if ('IntersectionObserver' in window && document.documentElement.classList.contains('lm-ready')) {
      var edge = new IntersectionObserver(function (entries) {
         entries.forEach(function (entry) {
            entry.target.classList.toggle('is-blank', entry.isIntersecting && !entry.target.classList.contains('is-in'));
         });
      });
      Array.prototype.slice.call(document.querySelectorAll('.sl-sum, .sl-cal')).forEach(function (block) {
         edge.observe(block);
      });
   }

   var pad = document.querySelector('[data-sl-pad]');
   if (!pad) return;
   var get = function (selector) {
      return pad.querySelector(selector);
   };
   var all = function (selector) {
      return Array.prototype.slice.call(pad.querySelectorAll(selector));
   };
   var cost = get('#sl-cost');
   var packs = get('#sl-packs');
   var price = get('#sl-price');
   var sum = get('.sl-sum');
   var pencil = get('[data-pencil]');

   var plain = function (n) {
      return String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
   };
   var peso = function (n) {
      return '₱' + plain(n);
   };

   // The whole sum. Whole pesos only: the stock moves in steps of 50, so 10% is always whole.
   var work = function (stock, made, each) {
      var back = stock + Math.round(stock / 10);
      var half = Math.floor(made / 2);
      return {
         back: back,
         half: half,
         allIn: made * each,
         halfIn: half * each,
         leftAll: made * each - back,
         leftHalf: half * each - back,
         need: Math.ceil(back / each)
      };
   };
   window.MoodengSidelineSum = work;

   // Write a figure, digit by digit, each one a little uneven. Only the digits that changed are
   // written again. Screen readers get the plain number.
   var write = function (name, text) {
      all('[data-fig="' + name + '"]').forEach(function (fig) {
         var before = fig.getAttribute('data-now');
         if (before === text) return;
         fig.setAttribute('data-now', text);
         fig.textContent = '';
         var said = document.createElement('span');
         said.className = 'lm-vh';
         said.textContent = text;
         var hand = document.createElement('span');
         hand.setAttribute('aria-hidden', 'true');
         text.split('').forEach(function (letter, i) {
            var mark = document.createElement('i');
            var seed = letter.charCodeAt(0) * 7 + i * 11;
            mark.textContent = letter;
            mark.style.setProperty('--t', String((seed % 7) - 3));
            mark.style.setProperty('--y', String((seed % 5) - 2));
            // Line the old and new numbers up from the right, the way a sum is written.
            if (before && before.charAt(before.length - text.length + i) !== letter) mark.className = 'is-new';
            hand.appendChild(mark);
         });
         fig.appendChild(said);
         fig.appendChild(hand);
      });
   };

   var STROKES = 5;
   var tally = function (count, need) {
      var out = '';
      for (var from = 0; from < count; from += STROKES) {
         var here = Math.min(STROKES, count - from);
         var lines = '';
         var paint = '';
         // The marks after the loan is covered get the yellow marker.
         var first = Math.max(0, need - from);
         if (first < here && first < 4) {
            var x = first === 0 ? 1 : first * 7 + 1.5;
            paint = '<path class="hl" d="M' + x + ' 5H' + (here === 5 ? 34 : here * 7 + 2) + 'V25H' + x + 'z" />';
         }
         for (var k = 0; k < Math.min(here, 4); k++) {
            var lean = (((from + k) * 7) % 5) - 2;
            lines += '<path d="M' + (5 + k * 7 + lean * 0.3).toFixed(1) + ' ' + (4 + Math.abs(lean) * 0.5).toFixed(1) + 'L' + (5 + k * 7 - lean * 0.35).toFixed(1) + ' ' + (26 - Math.abs(lean) * 0.4).toFixed(1) + '" />';
         }
         if (here === 5) lines += '<path d="M1.5 ' + (21 + (from % 3)) + 'L32 ' + (8 - (from % 2)) + '" />';
         out += '<svg viewBox="0 0 36 30">' + paint + lines + '</svg>';
      }
      get('[data-tally]').innerHTML = out;
   };

   var end = function (which, name, left) {
      var cell = get('[data-end="' + which + '"]');
      cell.classList.toggle('is-short', left < 0);
      cell.querySelector('[data-say]').textContent = left < 0 ? 'You would be short' : 'What is left';
      write(name, peso(left));
      // ₱10,000 and up is set smaller, so the two answers never touch.
      get('[data-fig="' + name + '"]').classList.toggle('is-long', peso(left).length > 6);
   };

   var status = get('[data-status]');
   var needLine = get('[data-need]');
   var show = function () {
      var stock = Number(cost.value);
      var made = Number(packs.value);
      var each = Number(price.value);
      var r = work(stock, made, each);
      write('cost', peso(stock));
      write('packs', plain(made));
      write('price', peso(each));
      write('allSum', plain(made) + ' × ' + peso(each));
      write('halfSum', plain(r.half) + ' × ' + peso(each));
      write('allIn', peso(r.allIn));
      write('halfIn', peso(r.halfIn));
      write('backA', '− ' + peso(r.back));
      write('backB', '− ' + peso(r.back));
      end('all', 'leftAll', r.leftAll);
      end('half', 'leftHalf', r.leftHalf);
      if (r.need > made) needLine.innerHTML = 'Even <b>all ' + made + '</b> packs would not pay back the loan.';
      else if (r.need === made) needLine.innerHTML = 'You must sell <b>all ' + made + '</b> packs just to pay back the loan.';
      else needLine.innerHTML = 'You must sell <b>' + r.need + ' of ' + made + '</b> packs just to pay back the loan.';
      tally(made, r.need);
      [cost, packs, price].forEach(function (input) {
         var at = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min));
         // The thumb is 30px wide, so its middle does not travel the whole track.
         input.style.setProperty('--f', 'calc(15px + (100% - 30px) * ' + at.toFixed(4) + ')');
         input.setAttribute('aria-valuetext', input === packs ? made + ' packs' : peso(Number(input.value)));
         all('[data-step-for="' + input.id + '"]').forEach(function (button) {
            var atEnd = button.getAttribute('data-by') === '-1' ? Number(input.value) <= Number(input.min) : Number(input.value) >= Number(input.max);
            button.setAttribute('aria-disabled', String(atEnd));
         });
      });
      return r;
   };

   // ---- The pencil ----
   // Its resting place is set in the CSS (bottom right of the pad). These work out how far it has to
   // move for its tip to touch a figure.
   var reach = function (fig, side) {
      var padBox = pad.getBoundingClientRect();
      var box = fig.getBoundingClientRect();
      var x = (side === 'end' ? box.right : box.left) - padBox.left - pencil.offsetLeftNow;
      var y = box.top + box.height * 0.82 - padBox.top - pencil.offsetTopNow;
      return x.toFixed(1) + 'px ' + y.toFixed(1) + 'px';
   };
   var place = function () {
      var style = window.getComputedStyle(pencil);
      pencil.offsetLeftNow = parseFloat(style.left) || 0;
      pencil.offsetTopNow = (parseFloat(style.top) || 0) + (parseFloat(style.height) || 0) / 2;
   };
   var figures = all('.sl-sum .sl-fig').sort(function (a, b) {
      return Number(a.style.getPropertyValue('--i')) - Number(b.style.getPropertyValue('--i'));
   });
   var run = null;
   // The sum is written out each time it comes on screen: the figures by CSS (.is-in, one after
   // another by --i), and the pencil here, on the same clock: 0.15s, then 0.13s a figure.
   var writeOut = function () {
      if (!pencil.animate) return;
      place();
      var total = 150 + figures.length * 130 + 480;
      var frames = [{ translate: '0px 0px', offset: 0 }];
      figures.forEach(function (fig, i) {
         frames.push({ translate: reach(fig, 'start'), offset: (150 + i * 130) / total });
         frames.push({ translate: reach(fig, 'end'), offset: (150 + i * 130 + 118) / total });
      });
      frames.push({ translate: '0px 0px', offset: 1, easing: 'ease-out' });
      if (run) run.cancel();
      run = pencil.animate(frames, { duration: total, easing: 'linear' });
   };
   sum.addEventListener('lm:in', writeOut);

   var rest = 0;
   var settle = function () {
      pencil.classList.remove('is-writing');
      pencil.style.translate = '0px 0px';
      all('.is-short .sl-ring path').forEach(function (path) {
         if (path.animate) path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 480, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
      });
      var r = work(Number(cost.value), Number(packs.value), Number(price.value));
      var said = function (left) {
         return left < 0 ? 'you would be short ' + peso(left) : 'what is left is ' + peso(left);
      };
      status.textContent = 'You pay back ' + peso(r.back) + '. If you sell every pack, ' + said(r.leftAll) + '. If you sell only half, ' + said(r.leftHalf) + '.';
   };
   var changed = function () {
      show();
      if (run) run.cancel();
      place();
      pencil.classList.add('is-writing');
      pencil.style.translate = reach(get('[data-fig="leftHalf"]'), 'end');
      window.clearTimeout(rest);
      rest = window.setTimeout(settle, 620);
   };
   [cost, packs, price].forEach(function (input) {
      input.addEventListener('input', changed);
   });

   // Plus and minus. Hold one down and it keeps going, faster.
   all('.sl-step').forEach(function (button) {
      var input = get('#' + button.getAttribute('data-step-for'));
      var by = Number(button.getAttribute('data-by')) * Number(input.step);
      var timer = 0;
      var held = false;
      var once = function () {
         var next = Math.max(Number(input.min), Math.min(Number(input.max), Number(input.value) + by));
         if (next === Number(input.value)) return;
         input.value = String(next);
         changed();
      };
      var stop = function () {
         window.clearTimeout(timer);
      };
      button.addEventListener('pointerdown', function (event) {
         if (event.button) return;
         held = false;
         var wait = 420;
         var again = function () {
            held = true;
            once();
            wait = Math.max(45, wait * 0.62);
            timer = window.setTimeout(again, wait);
         };
         stop();
         timer = window.setTimeout(again, wait);
      });
      ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(function (name) {
         button.addEventListener(name, stop);
      });
      button.addEventListener('contextmenu', function (event) {
         event.preventDefault();
      });
      button.addEventListener('click', function () {
         if (!held) once();
         held = false;
      });
   });

   // The browser may bring back numbers the reader had set, so work the sum out from the inputs now.
   pad.classList.add('is-live');
   show();
})();
