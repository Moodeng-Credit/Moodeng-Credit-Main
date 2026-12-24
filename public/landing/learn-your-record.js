// /credit-record: the scene on the first screen, and the two switches. Needs learn.js (it moves the scene).
//  - The scene: each scroll step stamps one more slot. Scroll back and the stamps lift off again.
//  - "Fourth loan paid late": the same record, with one Late stamp.
//  - "Link on / Link off": what the four people see when you turn the link off.
// The motion plays for everyone, on purpose.
(function () {
   var find = function (name) {
      return document.querySelector('[data-yr-' + name + ']');
   };

   // ---------- The record that builds as you scroll ----------
   var LINES = [
      'Repay a loan on time and it gets a stamp. Scroll to build one.',
      'Your first repayment starts your record.',
      'On time means paid in full by the end of the day it was due.',
      'Every loan you repay goes on it.',
      'The month you started stays on it.',
      'It shows how you repay. Not how much you borrowed.',
      'Six paydays later, this is yours to show.'
   ];
   var scene = document.getElementById('yr-scene');
   var card = find('card');
   var line = find('line');
   var repaid = find('repaid');
   var onTime = find('ontime');
   var stamper = find('stamper');
   if (scene && card && line && stamper && scene.hasAttribute('data-step')) {
      var slots = Array.prototype.slice.call(card.querySelectorAll('.yr-slot'));
      var shown = -1;
      var lineTimer = 0;
      var sayTimer = 0;

      var say = function (n) {
         card.classList.toggle('is-empty', n === 0);
         if (n === 0) return;
         repaid.textContent = n + (n === 1 ? ' loan repaid.' : ' loans repaid.');
         onTime.textContent = n + ' on time.';
      };

      var press = function (slot) {
         var well = slot.querySelector('.yr-well').getBoundingClientRect();
         var hold = stamper.parentNode.getBoundingClientRect();
         stamper.style.setProperty('--x', (well.left + well.width / 2 - hold.left).toFixed(1) + 'px');
         stamper.style.setProperty('--y', (well.top + well.height / 2 - hold.top).toFixed(1) + 'px');
         [stamper, card].forEach(function (node) {
            node.classList.remove('is-pressing');
         });
         void stamper.getBoundingClientRect(); // start the animation again
         [stamper, card].forEach(function (node) {
            node.classList.add('is-pressing');
         });
      };

      var show = function (n) {
         if (n === shown) return;
         var before = shown;
         shown = n;
         slots.forEach(function (slot, i) {
            // Several at once (a fast scroll): they land one after another.
            slot.style.setProperty('--wait', i < n && i >= before ? ((i - Math.max(before, 0)) * 0.07 + 0.24).toFixed(2) + 's' : '0s');
            slot.classList.toggle('is-on', i < n);
         });
         window.clearTimeout(sayTimer);
         if (n > before && before >= 0) {
            press(slots[n - 1]);
            sayTimer = window.setTimeout(function () { say(n); }, 260); // the number changes as the stamp lands
         } else {
            say(n);
         }
         line.classList.add('is-changing');
         window.clearTimeout(lineTimer);
         lineTimer = window.setTimeout(function () {
            line.textContent = LINES[n];
            line.classList.remove('is-changing');
         }, before < 0 ? 0 : 180);
      };

      show(Number(scene.getAttribute('data-step')) || 0);
      scene.addEventListener('lm:step', function (event) {
         show(event.detail.step);
      });
   }

   // ---------- What if one was late ----------
   var lateSwitch = find('late-switch');
   var page = find('page');
   if (lateSwitch && page) {
      var setLate = function (late) {
         lateSwitch.setAttribute('aria-checked', String(late));
         page.classList.toggle('is-late', late);
         find('page-ontime').textContent = late ? '5 on time.' : '6 on time.';
         find('late-date').textContent = late ? 'Nov 19' : 'Nov 15';
         find('f-ontime').textContent = late ? '5' : '6';
         find('f-late').textContent = late ? '1' : '0';
      };
      setLate(true);
      lateSwitch.addEventListener('click', function () {
         page.classList.add('is-touched');
         setLate(lateSwitch.getAttribute('aria-checked') !== 'true');
      });
   }

   // ---------- Link on / Link off ----------
   var linkSwitch = find('link-switch');
   var fan = find('fan');
   if (linkSwitch && fan) {
      // A link that was turned off stays off. Turning sharing on again makes a new one.
      var links = ['moodeng.app/r/7KQ2-M4XD', 'moodeng.app/r/9XWP-3HTR'];
      var used = 0;
      linkSwitch.addEventListener('click', function () {
         var on = linkSwitch.getAttribute('aria-checked') !== 'true';
         if (on) used += 1;
         linkSwitch.setAttribute('aria-checked', String(on));
         find('link-word').textContent = on ? 'on' : 'off';
         fan.classList.toggle('is-off', !on);
         fan.classList.add('is-touched');
         find('link').textContent = on ? links[used % links.length] : 'This link is off';
         find('link-say').textContent = on
            ? 'A new link. The old one stays off.'
            : 'They see one line: “There is no credit record at this link.”';
      });
   }
})();
