// /companies: the walk-through of the company page (2026-12-22). Five short scenes that play in a
// loop like a video: a pointer moves, taps, and the page answers. Sample data only.
// Nothing here checks prefers-reduced-motion: George's Mac has it on and the demo must still play.
(function () {
   var player = document.querySelector('[data-player]');
   if (!player) return;
   var app = player.querySelector('[data-app]');
   var cursor = player.querySelector('[data-cursor]');
   var caps = Array.prototype.slice.call(player.querySelectorAll('[data-cap]'));
   var chaps = Array.prototype.slice.call(player.querySelectorAll('[data-go]'));
   var toggle = player.querySelector('[data-toggle]');

   var STATES = ['s0-a', 's0-b', 's2-sent', 's2-toast', 's3-pop', 's3-pick', 's3-moved', 'ph-1', 'ph-2'];
   // Each scene: what is already true when it opens, how long it runs, and its steps.
   var SCENES = [
      { keep: [], ms: 5600, steps: [
         [700, function () { point('[data-s0-yes="0"]'); }],
         [1650, function () { tap('[data-s0-yes="0"]', 's0-a'); }],
         [2500, function () { point('[data-s0-yes="1"]'); }],
         [3400, function () { tap('[data-s0-yes="1"]', 's0-b'); }],
         [4300, hidePointer]
      ] },
      { keep: ['s0-a', 's0-b'], ms: 5400, steps: [
         [900, function () { on('ph-1'); }],
         [2100, function () { on('ph-2'); }]
      ] },
      { keep: ['s0-a', 's0-b'], ms: 6000, steps: [
         [1500, function () { point('[data-s2-send]'); }],
         [2600, function () { tap('[data-s2-send]', 's2-sent'); }],
         [3200, function () { on('s2-toast'); }],
         [3600, hidePointer]
      ] },
      { keep: ['s0-a', 's0-b'], ms: 6400, steps: [
         [700, function () { point('[data-s3-late]'); }],
         [1600, function () { tap('[data-s3-late]', 's3-pop'); }],
         [2500, function () { point('[data-s3-day]'); }],
         [3300, function () { tap('[data-s3-day]', 's3-pick'); }],
         [3900, function () { off('s3-pop'); on('s3-moved'); }],
         [4300, hidePointer]
      ] },
      { keep: ['s0-a', 's0-b', 's2-sent'], ms: 5400, steps: [
         [1000, function () { on('ph-1'); }],
         [1900, function () { on('ph-2'); }]
      ] }
   ];

   var at = 0;
   var timers = [];
   var startedAt = 0;
   var elapsed = 0;
   var paused = false;
   var visible = false;
   var raf = 0;

   function on(name) { app.classList.add(name); }
   function off(name) { app.classList.remove(name); }
   function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
   function clearTimers() { timers.forEach(clearTimeout); timers = []; }

   function point(selector) {
      var target = app.querySelector(selector);
      if (!target) return;
      var box = app.getBoundingClientRect();
      var t = target.getBoundingClientRect();
      if (!t.width) return;
      cursor.style.setProperty('--x', Math.round(t.left - box.left + t.width * 0.55) + 'px');
      cursor.style.setProperty('--y', Math.round(t.top - box.top + t.height * 0.5) + 'px');
      cursor.classList.add('is-on');
   }
   function tap(selector, state) {
      var target = app.querySelector(selector);
      cursor.classList.add('is-tap');
      if (target) target.classList.add('is-down');
      later(170, function () {
         cursor.classList.remove('is-tap');
         if (target) target.classList.remove('is-down');
         on(state);
      });
   }
   function hidePointer() { cursor.classList.remove('is-on'); }

   function show(index) {
      clearTimers();
      at = index;
      var scene = SCENES[at];
      STATES.forEach(function (name) { app.classList.toggle(name, scene.keep.indexOf(name) !== -1); });
      hidePointer();
      app.setAttribute('data-at', String(at));
      caps.forEach(function (cap, i) { cap.classList.toggle('is-on', i === at); });
      chaps.forEach(function (chap, i) {
         chap.classList.toggle('is-on', i === at);
         chap.setAttribute('aria-current', i === at ? 'step' : 'false');
         chap.firstElementChild.style.setProperty('--p', i < at ? 1 : 0);
      });
      elapsed = 0;
      run();
   }

   // Run (or carry on) the current scene from `elapsed`.
   function run() {
      clearTimers();
      cancelAnimationFrame(raf);
      if (paused || !visible) return;
      var scene = SCENES[at];
      startedAt = performance.now() - elapsed;
      scene.steps.forEach(function (step) {
         if (step[0] >= elapsed) later(step[0] - elapsed, step[1]);
      });
      later(scene.ms - elapsed, function () { show((at + 1) % SCENES.length); });
      tick();
   }
   function tick() {
      var bar = chaps[at].firstElementChild;
      bar.style.setProperty('--p', Math.min(1, (performance.now() - startedAt) / SCENES[at].ms).toFixed(3));
      raf = requestAnimationFrame(tick);
   }
   function hold() {
      elapsed = performance.now() - startedAt;
      clearTimers();
      cancelAnimationFrame(raf);
   }

   chaps.forEach(function (chap, i) {
      chap.addEventListener('click', function () { show(i); });
   });
   toggle.addEventListener('click', function () {
      paused = !paused;
      player.classList.toggle('is-paused', paused);
      toggle.setAttribute('aria-label', paused ? 'Play the demo' : 'Pause the demo');
      if (paused) hold(); else run();
   });

   // Play only while the demo is on screen, and start from the top each time it comes back.
   if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
         entries.forEach(function (entry) {
            var now = entry.isIntersecting;
            if (now === visible) return;
            visible = now;
            if (visible) run(); else hold();
         });
      }, { threshold: 0.25 }).observe(app);
   } else {
      visible = true;
   }
   document.addEventListener('visibilitychange', function () {
      if (document.hidden) hold(); else run();
   });
   show(0);
})();
