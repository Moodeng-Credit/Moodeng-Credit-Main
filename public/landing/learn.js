// The "learn more" pages (see learn.css). Loaded by each of them, before its own script.
//  - [data-lm-watch]  gets .is-in while it is on screen and loses it once it has fully left, so its
//                     animation plays again every time.
//  - [data-lm-pin]    a scene that stays while you scroll: --p (0 to 1) and data-step are set on it.
//  - [data-lm-scroll] --p (0 to 1) as the block passes through the screen.
//  - [data-lm-count]  counts up to its number each time it comes on screen.
//  - [data-lm-next]   is filled with links to the other pages.
//  - [data-lm-tool]   something the reader drags or fills in: the chat button does not cover it on phones.
// Nothing here checks prefers-reduced-motion, on purpose.
(function () {
   var doc = document.documentElement;
   var all = function (selector, root) {
      return Array.prototype.slice.call((root || document).querySelectorAll(selector));
   };

   // The other pages. One list, so every page links to the same set.
   var PAGES = [
      { href: '/the-loan', title: 'The loan', line: 'One cost, one date. It never grows by itself.' },
      { href: '/payday-gap', title: 'The gap before payday', line: 'What people borrow for, from real loans.' },
      { href: '/safe', title: 'Your phone stays yours', line: 'What we ask for, and what we never touch.' },
      { href: '/credit-record', title: 'Your credit record', line: 'What it shows, who sees it, how to share it.' },
      { href: '/funded', title: 'Funded on Moodeng', line: 'Real loans, as they happen.' },
      { href: '/stories', title: 'Moo-borrower stories', line: 'What they wrote to us, word for word.' },
      { href: '/loan-app-check', title: 'Five questions for any loan app', line: 'How to tell a fair lender from an illegal OLA.' },
      { href: '/sideline', title: 'Add a sideline', line: 'Do the math before you buy the stock.' },
      { href: '/how-we-use-ai', title: 'How we use AI', line: 'What it reads, and what people do.' },
      { href: '/how-it-works', title: 'How it works', line: 'From sign-up to cash, step by step.' }
   ];
   window.MoodengLearnPages = PAGES;

   var here = window.location.pathname.replace(/\/+$/, '') || '/';
   if (here === '/your-record') here = '/credit-record'; // both addresses open the same page
   var ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>';

   all('[data-lm-next]').forEach(function (holder) {
      // Start after this page in the list, so neighbouring pages do not all show the same three.
      var at = -1;
      PAGES.forEach(function (page, i) {
         if (page.href === here) at = i;
      });
      var want = Number(holder.getAttribute('data-lm-next')) || 4;
      var picks = [];
      for (var i = 1; i < PAGES.length && picks.length < want; i++) {
         var page = PAGES[(at + i + PAGES.length) % PAGES.length];
         if (page.href !== here) picks.push(page);
      }
      holder.textContent = '';
      picks.forEach(function (page) {
         var link = document.createElement('a');
         link.href = page.href;
         var title = document.createElement('b');
         title.textContent = page.title;
         var line = document.createElement('span');
         line.textContent = page.line;
         link.appendChild(title);
         link.appendChild(line);
         link.insertAdjacentHTML('beforeend', ARROW);
         holder.appendChild(link);
      });
   });

   all('.lm-nav a').forEach(function (link) {
      if (link.getAttribute('href') === here) link.setAttribute('aria-current', 'page');
   });

   var top = document.querySelector('.lm-top');
   var clamp = function (n) {
      return n < 0 ? 0 : n > 1 ? 1 : n;
   };
   var pins = all('[data-lm-pin]');
   var scrolls = all('[data-lm-scroll]');
   var ticking = false;
   var measure = function () {
      ticking = false;
      var vh = window.innerHeight;
      if (top) top.classList.toggle('is-floating', window.scrollY > 24);
      pins.forEach(function (pin) {
         var rect = pin.getBoundingClientRect();
         var room = rect.height - vh;
         var p = room > 0 ? clamp(-rect.top / room) : rect.top < 0 ? 1 : 0;
         var steps = Number(pin.getAttribute('data-lm-steps')) || 1;
         var step = Math.min(steps - 1, Math.floor(p * steps));
         pin.style.setProperty('--p', p.toFixed(4));
         if (pin.getAttribute('data-step') !== String(step)) {
            pin.setAttribute('data-step', String(step));
            pin.dispatchEvent(new CustomEvent('lm:step', { detail: { step: step, steps: steps } }));
         }
      });
      scrolls.forEach(function (block) {
         var rect = block.getBoundingClientRect();
         block.style.setProperty('--p', clamp((vh - rect.top) / (vh + rect.height)).toFixed(4));
      });
   };
   var onScroll = function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(measure);
   };
   window.addEventListener('scroll', onScroll, { passive: true });
   window.addEventListener('resize', onScroll);
   measure();

   var countUp = function (node) {
      var to = Number(node.getAttribute('data-lm-count'));
      if (!isFinite(to)) return;
      var places = (node.getAttribute('data-lm-count').split('.')[1] || '').length;
      var before = node.getAttribute('data-lm-before') || '';
      var after = node.getAttribute('data-lm-after') || '';
      var start = performance.now();
      var took = 900;
      var frame = function (now) {
         var t = clamp((now - start) / took);
         var eased = 1 - Math.pow(1 - t, 4);
         node.textContent = before + (to * eased).toFixed(places) + after;
         if (t < 1) window.requestAnimationFrame(frame);
      };
      window.requestAnimationFrame(frame);
   };

   var watched = all('[data-lm-watch]');
   if (!('IntersectionObserver' in window)) {
      watched.forEach(function (block) {
         block.classList.add('is-in');
      });
      return;
   }
   doc.classList.add('lm-ready');

   // While a [data-lm-tool] (a slider, a calculator) is where the chat button floats, the button steps aside on phones.
   var tools = all('[data-lm-tool]');
   if (tools.length) {
      var under = new IntersectionObserver(
         function (entries) {
            entries.forEach(function (entry) {
               entry.target.toggleAttribute('data-lm-under', entry.isIntersecting);
            });
            doc.classList.toggle('lm-tool-on', !!document.querySelector('[data-lm-under]'));
         },
         { rootMargin: '-84% 0px 0px 0px' }
      );
      tools.forEach(function (tool) {
         under.observe(tool);
      });
   }
   var goIn = new IntersectionObserver(
      function (entries) {
         entries.forEach(function (entry) {
            if (!entry.isIntersecting || entry.target.classList.contains('is-in')) return;
            entry.target.classList.add('is-in');
            all('[data-lm-count]', entry.target).forEach(countUp);
            entry.target.dispatchEvent(new CustomEvent('lm:in'));
         });
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.16 }
   );
   var goOut = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
         if (entry.isIntersecting || !entry.target.classList.contains('is-in')) return;
         entry.target.classList.remove('is-in');
         entry.target.dispatchEvent(new CustomEvent('lm:out'));
      });
   });
   watched.forEach(function (block) {
      goIn.observe(block);
      goOut.observe(block);
   });
})();
