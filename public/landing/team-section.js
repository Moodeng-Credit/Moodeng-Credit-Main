// "Meet the team": the title slides in from the right and the faces pop in each time the section is
// scrolled to. Tapping a face sends a wave and keeps its card open; tapping elsewhere closes it.
// Without JavaScript everything is simply visible and the cards show on hover. Loaded by both home pages.
(function () {
   var section = document.querySelector('.team');
   if (!section) return;
   var people = Array.prototype.slice.call(section.querySelectorAll('.team-person'));
   var closeAll = function (except) {
      people.forEach(function (person) {
         if (person === except) return;
         person.classList.remove('is-open');
         person.setAttribute('aria-expanded', 'false');
      });
   };
   people.forEach(function (person) {
      person.addEventListener('click', function (event) {
         if (event.target.closest && event.target.closest('a')) return;
         var open = !person.classList.contains('is-open');
         closeAll(person);
         person.classList.toggle('is-open', open);
         person.setAttribute('aria-expanded', open ? 'true' : 'false');
         var wave = document.createElement('span');
         wave.className = 'team-wave';
         wave.setAttribute('aria-hidden', 'true');
         wave.textContent = '👋';
         person.querySelector('.team-face').appendChild(wave);
         window.setTimeout(function () {
            wave.remove();
         }, 950);
      });
      person.addEventListener('keydown', function (event) {
         if (event.key !== 'Enter' && event.key !== ' ') return;
         event.preventDefault();
         person.click();
      });
   });
   document.addEventListener('click', function (event) {
      if (!section.contains(event.target) || !event.target.closest('.team-person')) closeAll(null);
   });
   if (!('IntersectionObserver' in window)) return section.classList.add('is-in');
   section.classList.add('team-ready');
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting) {
               section.classList.remove('is-in');
               closeAll(null);
            } else if (entry.intersectionRatio >= 0.3) section.classList.add('is-in');
         });
      },
      { threshold: [0, 0.3] }
   ).observe(section);
})();
