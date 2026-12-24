// /payday-gap: the wall calendar. learn.js sets --p (0 to 1) and data-step on the scene as the reader
// scrolls; here that number moves the date frame, crosses out the days, pulls the highlighter over
// the gap and drops the bills, the loan slip and the stamp. Scrolling back undoes it.
(function () {
   var pin = document.querySelector('.pg-pin');
   if (!pin) return;
   var today = pin.querySelector('.pg-today');
   var count = pin.querySelector('[data-pg-count]');
   var days = Array.prototype.slice.call(pin.querySelectorAll('[data-d]'));
   var gap = pin.querySelectorAll('.pg-d.gap').length;

   // Where in the scroll each thing happens (0 is the first screen, 1 the end of the scene).
   var AT = { bill: 0.25, rent: 0.31, gap: 0.35, bridge: 0.5, paid: 0.88 };
   var part = function (p, from, to) {
      var t = (p - from) / (to - from);
      return t < 0 ? 0 : t > 1 ? 1 : t;
   };
   var before = { day: 0, lit: -1 };

   var draw = function () {
      var p = parseFloat(pin.style.getPropertyValue('--p')) || 0;
      // The 8th to the 12th, a stop on the day the bill is due, then on to the 31st.
      var day = 8 + Math.round(4 * part(p, 0.04, 0.22)) + Math.round(19 * part(p, 0.75, AT.paid));
      var lit = Math.round(gap * part(p, AT.gap, 0.47));
      pin.classList.toggle('is-bill', p >= AT.bill);
      pin.classList.toggle('is-rent', p >= AT.rent);
      pin.classList.toggle('is-gap', lit > 0);
      pin.classList.toggle('is-bridge', p >= AT.bridge);
      pin.classList.toggle('is-paid', p >= AT.paid);
      if (day !== before.day) {
         before.day = day;
         today.style.setProperty('--c', (day + 3) % 7);
         today.style.setProperty('--w', Math.floor((day + 3) / 7));
      }
      days.forEach(function (cell) {
         var d = Number(cell.getAttribute('data-d'));
         cell.classList.toggle('is-over', d < day);
         if (d >= 12 && d <= 29) cell.classList.toggle('is-lit', d - 11 <= lit);
      });
      if (lit !== before.lit) {
         before.lit = lit;
         count.textContent = String(lit || gap);
      }
   };

   // learn.js writes --p on the scene's style, so follow that one attribute.
   new MutationObserver(draw).observe(pin, { attributes: true, attributeFilter: ['style'] });
   draw();
})();
