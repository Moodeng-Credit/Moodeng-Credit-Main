// "What people use it for": the cards come out of the phone when the section scrolls into view,
// then drift gently; the short lines below appear one at a time as each is scrolled to.
// Everything goes back when it has fully left the screen, so it plays again on the way back
// (George, 2026-11-29: MAKE by KBank replays, ours played once and stayed done).
// Without JavaScript a <noscript> rule in each page shows everything. Loaded by both home pages.
(function () {
   var section = document.querySelector('.uses');
   if (!section) return;
   var bits = Array.prototype.slice.call(section.querySelectorAll('.uses-bit'));
   var stage = section.querySelector('.uses-stage') || section;
   var driftTimer = 0;
   // The phone: reasons get typed into the form one after another, and coins float out of it.
   var phone = section.querySelector('.uses-phone');
   var reasons = ['Electric bill is due before my salary comes.', 'Stock for my small store this week.', 'Food and fare until payday.'];
   var typeTimer = 0;
   var typeSpan = null;
   if (phone) {
      var typeBox = document.createElement('span');
      typeBox.className = 'uses-type';
      typeBox.setAttribute('aria-hidden', 'true');
      typeSpan = document.createElement('span');
      typeBox.appendChild(typeSpan);
      phone.appendChild(typeBox);
      var glow = document.createElement('span');
      glow.className = 'uses-glow';
      phone.appendChild(glow);
      var coins = document.createElement('span');
      coins.className = 'uses-coins';
      coins.setAttribute('aria-hidden', 'true');
      coins.innerHTML = '<i>$</i><i>$</i><i>$</i>';
      stage.appendChild(coins);
   }
   var typeLoop = function (which, at) {
      if (!typeSpan) return;
      var text = reasons[which % reasons.length];
      typeSpan.textContent = text.slice(0, at);
      typeTimer = window.setTimeout(
         function () {
            if (at < text.length) typeLoop(which, at + 1);
            else typeLoop(which + 1, 0);
         },
         at < text.length ? 55 : 2200
      );
   };
   var showCards = function () {
      if (section.classList.contains('is-in')) return;
      section.classList.add('is-in');
      window.clearTimeout(typeTimer);
      typeLoop(0, 0);
      driftTimer = window.setTimeout(function () {
         section.classList.add('is-drifting');
      }, 1500);
   };
   var hideCards = function () {
      window.clearTimeout(driftTimer);
      window.clearTimeout(typeTimer);
      section.classList.remove('is-in', 'is-drifting');
   };
   if (!('IntersectionObserver' in window)) {
      showCards();
      bits.forEach(function (bit) {
         bit.classList.add('is-in');
      });
      return;
   }
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) hideCards();
            else if (entry.intersectionRatio >= 0.35) showCards();
         });
      },
      { threshold: [0, 0.35] }
   ).observe(stage);
   var bitIn = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (entry.isIntersecting) entry.target.classList.add('is-in');
         });
      },
      { rootMargin: '0px 0px -14% 0px', threshold: 0.6 }
   );
   var bitOut = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
         if (!entry.isIntersecting) entry.target.classList.remove('is-in');
      });
   });
   bits.forEach(function (bit) {
      bitIn.observe(bit);
      bitOut.observe(bit);
   });
})();
