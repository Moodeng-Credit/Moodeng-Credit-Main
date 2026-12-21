// "Watch how it works" carousel: the arrows move one card at a time and grey out at each end.
// Swiping works without this file. Loaded by both home pages.
(function () {
   var section = document.querySelector('.vids');
   if (!section) return;
   var track = section.querySelector('.vids-track');
   var prev = section.querySelector('[data-vids-prev]');
   var next = section.querySelector('[data-vids-next]');
   if (!track || !prev || !next) return;
   var stepSize = function () {
      var first = track.querySelector('.vids-item');
      return first ? first.getBoundingClientRect().width + 16 : 260;
   };
   var update = function () {
      prev.disabled = track.scrollLeft < 8;
      next.disabled = track.scrollLeft + track.clientWidth > track.scrollWidth - 8;
   };
   prev.addEventListener('click', function () {
      track.scrollBy({ left: -stepSize(), behavior: 'smooth' });
   });
   next.addEventListener('click', function () {
      track.scrollBy({ left: stepSize(), behavior: 'smooth' });
   });
   track.addEventListener('scroll', update, { passive: true });
   window.addEventListener('resize', update);
   update();
})();
