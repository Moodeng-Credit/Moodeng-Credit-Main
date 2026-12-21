// "Not just bills": the real borrower's video loads only when the section comes near the screen
// (it is the only video file on the page), plays muted on a loop, and pauses once it has left.
// It plays even when the device asks for reduced motion (George, 2026-11-29). Without JavaScript
// the poster photo shows. Loaded by both home pages.
(function () {
   var video = document.querySelector('.grow video[data-src]');
   if (!video) return;
   var start = function () {
      if (!video.getAttribute('src')) video.setAttribute('src', video.getAttribute('data-src'));
      var played = video.play();
      if (played && played.catch) played.catch(function () {});
   };
   if (!('IntersectionObserver' in window)) {
      start();
      return;
   }
   new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (entry.isIntersecting) start();
            else if (video.getAttribute('src')) video.pause();
         });
      },
      { rootMargin: '300px 0px' }
   ).observe(video);
})();
