// /funded: the latest real loans as paper tickets in a rack (2026-12-25).
// Asks the same public, anonymous landing_activity() function as the home page (see live-section.js):
// two initials, amount, broad group, minutes to fund, time, plus a few fresh figures. If it fails, the
// page keeps the one saved day written in funded.html, with its date and with no figures at all.
// Nothing from the feed goes into innerHTML: text only.
// Nothing here checks prefers-reduced-motion, on purpose.
(function () {
   var main = document.querySelector('.lm main');
   var list = document.querySelector('[data-fd-list]');
   if (!main || !list) return;
   var find = function (name) {
      return document.querySelector('[data-fd-' + name + ']');
   };
   var hero = document.querySelector('.fd-hero');
   var dayLabel = find('day');
   var tip = find('tip');
   var receipt = find('receipt');
   var FEED = 'https://qplmmxynzxzkfxtayoqr.supabase.co/rest/v1/rpc/landing_activity';
   var KEY = 'sb_publishable_iS4m6B9ej4AUhve4pkj29w_5TDEUNzh';
   var MAX_ROWS = 6;
   var SAVED_AFTER = 2600; // no answer yet: show the saved day, swap later if the answer comes
   var STALE = 5 * 60000; // back on this tab after this long: ask again

   // Drawn icons, one stroke weight. Fixed shapes; nothing from the feed is in them.
   var ICONS = {
      'Bills and rent': ['M13 2.8L5.5 13.2h5.2L10 21.2l7.6-10.6h-5.3z'],
      'Business stock': ['M4 9.5l1.4-5h13.2l1.4 5', 'M4 9.5a2.7 2.7 0 0 0 5.33 0 2.7 2.7 0 0 0 5.34 0 2.7 2.7 0 0 0 5.33 0', 'M5.5 12.5V20h13v-7.5M10 20v-4.5h4V20'],
      'Food and fare': ['M3.5 11.5h17a8.5 8.5 0 0 1-17 0z', 'M9 20.5h6M9.5 8c0-1.2 1-1.4 1-2.6M13.5 8c0-1.2 1-1.4 1-2.6'],
      'Personal need': ['M8.5 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0', 'M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5']
   };
   var SVG = 'http://www.w3.org/2000/svg';
   var icon = function (kind) {
      var svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      (ICONS.hasOwnProperty(kind) ? ICONS[kind] : ICONS['Personal need']).forEach(function (d) {
         var path = document.createElementNS(SVG, 'path');
         path.setAttribute('d', d);
         svg.appendChild(path);
      });
      return svg;
   };
   var el = function (tag, className, text) {
      var node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
   };

   // ---- Words for times. Always Philippine time, whatever the phone is set to.
   var clock = function (ms, options) {
      options.timeZone = 'Asia/Manila';
      return new Intl.DateTimeFormat('en-US', options).format(new Date(ms)).replace(/\s?([AP])M$/, function (all, half) {
         return ' ' + half.toLowerCase() + 'm';
      });
   };
   var time = function (ms) {
      return clock(ms, { hour: 'numeric', minute: '2-digit' });
   };
   var dayTime = function (ms) {
      return clock(ms, { weekday: 'short' }) + ' ' + time(ms);
   };
   var many = function (n, word) {
      return n + ' ' + word + (n === 1 ? '' : 's');
   };
   var waited = function (minutes) {
      if (minutes <= 90) return minutes + ' min';
      if (minutes < 36 * 60) return many(Math.round(minutes / 60), 'hour');
      return many(Math.round(minutes / 1440), 'day');
   };
   var ago = function (ms) {
      var minutes = Math.max(1, Math.round((Date.now() - ms) / 60000));
      if (minutes < 60) return minutes + ' min ago';
      if (minutes < 23.5 * 60) return many(Math.round(minutes / 60), 'hour') + ' ago';
      return many(Math.max(1, Math.round(minutes / 1440)), 'day') + ' ago';
   };

   // ---- Rows, from the page or from the feed, in one shape.
   var clean = function (row) {
      var amount = Number(row.amount);
      var minutes = Math.round(Number(row.minutes));
      var at = new Date(row.at).getTime();
      if (!(amount > 0) || !(minutes >= 0) || !isFinite(at)) return null;
      return { amount: amount, minutes: Math.max(1, minutes), at: at, kind: String(row.kind || 'Personal need'), initials: row.initials ? String(row.initials) : '' };
   };
   var keep = function (row) {
      return row;
   };
   var saved = Array.prototype.slice
      .call(list.children)
      .map(function (li) {
         return clean({ amount: li.getAttribute('data-amount'), kind: li.getAttribute('data-kind'), minutes: li.getAttribute('data-min'), at: li.getAttribute('data-at') });
      })
      .filter(keep);
   var money = function (row) {
      return '$' + row.amount.toFixed(0);
   };

   // ---- The tickets
   var ticket = function (row, live) {
      var stub = el('button', 'fd-stub');
      stub.type = 'button';
      stub.setAttribute('aria-expanded', 'false');
      stub.appendChild(el('span', 'fd-amt', money(row)));
      var what = el('span', 'fd-for');
      what.appendChild(icon(row.kind));
      what.appendChild(el('b', '', 'for ' + row.kind.toLowerCase()));
      stub.appendChild(what);
      var meta = el('span', 'fd-meta');
      if (row.initials) meta.appendChild(el('span', 'fd-who', row.initials));
      meta.appendChild(el('span', 'fd-when', live ? ago(row.at) : time(row.at)));
      stub.appendChild(meta);
      var stamp = el('span', 'fd-stamp');
      stamp.appendChild(el('span', '', 'Funded'));
      stamp.appendChild(document.createTextNode(' '));
      stamp.appendChild(el('span', '', 'in ' + waited(row.minutes)));
      stub.appendChild(stamp);
      var say = live ? dayTime : time;
      var more = el('span', 'fd-more');
      more.appendChild(el('span', '', 'Asked ' + say(row.at - row.minutes * 60000)));
      more.appendChild(el('i'));
      more.appendChild(el('span', '', 'Funded ' + say(row.at)));
      stub.appendChild(more);
      var pocket = el('div', 'fd-pocket');
      var shift = el('div', 'fd-shift');
      shift.appendChild(stub);
      pocket.appendChild(shift);
      var slot = el('li', 'fd-slot');
      slot.appendChild(pocket);
      return slot;
   };
   var pullOut = function (stub) {
      Array.prototype.forEach.call(list.querySelectorAll('.fd-stub'), function (other) {
         var out = other === stub && !other.classList.contains('is-out');
         other.classList.toggle('is-out', out);
         other.setAttribute('aria-expanded', String(out));
      });
   };
   list.addEventListener('click', function (event) {
      var stub = event.target.closest && event.target.closest('button.fd-stub');
      if (!stub) return;
      settle();
      pullOut(stub);
   });

   // ---- Tickets arrive: each new one drops into the top slot and the rest move down one.
   // At most half of the rack at a time, so it always has tickets in it, also on a slow phone.
   var STEP = 420;
   var timers = [];
   var slots = function () {
      return Array.prototype.filter.call(list.children, function (slot) {
         return slot.offsetHeight > 0;
      });
   };
   var settle = function () {
      timers.forEach(window.clearTimeout);
      timers = [];
      list.classList.remove('is-moving');
      list.style.removeProperty('--o');
      Array.prototype.forEach.call(list.children, function (slot) {
         slot.classList.remove('is-waiting', 'is-new', 'is-peek');
      });
   };
   var arrive = function (fresh) {
      settle();
      var row = slots();
      var count = Math.min(fresh, Math.floor(row.length / 2) || 1, row.length);
      if (!count) return;
      row.slice(0, count).forEach(function (slot) {
         slot.classList.add('is-waiting');
      });
      list.style.setProperty('--o', String(-count));
      list.getBoundingClientRect(); // take the starting place before anything moves
      list.classList.add('is-moving');
      for (var k = 0; k < count; k++) {
         (function (left) {
            timers.push(
               window.setTimeout(function () {
                  list.style.setProperty('--o', String(-left));
                  row[left].classList.remove('is-waiting');
                  row[left].classList.add('is-new');
               }, 120 + (count - 1 - left) * STEP)
            );
         })(count - 1 - k);
      }
      timers.push(
         window.setTimeout(function () {
            settle();
            row[0].classList.add('is-peek'); // the newest one lifts a little: it can be pulled out
         }, 120 + count * STEP + 700)
      );
   };

   // ---- The rest of the page, from the same rows
   var fillExample = function (row, live) {
      var words = {
         initials: row.initials || 'A. B.',
         amount: money(row),
         kind: row.kind,
         wait: waited(row.minutes),
         time: live ? ago(row.at) : time(row.at)
      };
      Array.prototype.forEach.call(document.querySelectorAll('[data-fd-eg]'), function (node) {
         node.textContent = words[node.getAttribute('data-fd-eg')];
      });
   };
   // Only with figures that came back just now. Same limits as the home page's pills.
   var fillFigures = function (data) {
      var lines = [];
      var wait = Number(data.median_minutes_to_fund);
      var hasWait = wait > 0 && wait <= 120;
      if (data.funded_last_30_days >= 20) lines.push([String(Number(data.funded_last_30_days)), 'loans funded in the last 30 days']);
      if (data.due_total >= 20) lines.push([Math.floor((100 * data.due_repaid) / data.due_total) + '%', 'of due loans paid back']);
      if (hasWait) lines.push([wait + ' min', 'or less, for half of the loans in the last 90 days']);
      if (!receipt || !lines.length) return;
      receipt.textContent = '';
      lines.forEach(function (line) {
         var row = el('p', 'fd-receipt-row');
         row.appendChild(el('b', '', line[0]));
         row.appendChild(el('span', '', line[1]));
         receipt.appendChild(row);
      });
      receipt.appendChild(el('p', 'fd-receipt-read', 'Read ' + clock(Date.now(), { day: 'numeric', month: 'long' }) + ', ' + time(Date.now()) + ', Philippine time.'));
      receipt.closest('section').hidden = false;
   };

   // ---- Show a set of rows
   var newest = 0;
   var show = function (rows, live) {
      var fresh = rows.filter(function (row) {
         return !live || row.at > newest;
      }).length;
      settle();
      list.textContent = '';
      rows.forEach(function (row) {
         list.appendChild(ticket(row, live));
      });
      while (list.children.length < MAX_ROWS) list.appendChild(el('li', 'fd-slot'));
      main.setAttribute('data-fd', live ? 'live' : 'saved');
      if (dayLabel) dayLabel.textContent = live ? 'Live, read at ' + time(Date.now()) : 'Saturday, 28 November';
      if (tip) tip.hidden = false;
      fillExample(rows[0], live);
      if (live) newest = rows[0].at;
      if (fresh && live) arrive(fresh);
   };
   var showSaved = function () {
      if (main.getAttribute('data-fd') === 'wait') show(saved, false);
   };

   // It plays again each time the rack comes back on screen.
   var away = false;
   if (hero) {
      hero.addEventListener('lm:out', function () {
         away = true;
         pullOut(null);
      });
      hero.addEventListener('lm:in', function () {
         if (away && main.getAttribute('data-fd') !== 'wait') arrive(MAX_ROWS);
         away = false;
      });
   }

   // ---- Ask the feed
   var askedAt = 0;
   var ask = function () {
      askedAt = Date.now();
      return window
         .fetch(FEED, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: '{}' })
         .then(function (response) {
            if (!response.ok) throw new Error('feed ' + response.status);
            return response.json();
         })
         .then(function (data) {
            var rows = ((data && data.recent) || [])
               .map(function (row) {
                  return clean({ amount: row.amount, kind: row.kind, minutes: row.minutes_to_fund, at: row.funded_at, initials: row.initials });
               })
               .filter(keep)
               .slice(0, MAX_ROWS);
            if (!rows.length) throw new Error('empty feed');
            show(rows, true);
            fillFigures(data);
         });
   };
   if (!window.fetch || !window.Intl) {
      show(saved, false);
      return;
   }
   // While we wait: the saved day stays, with its date.
   main.setAttribute('data-fd', 'wait');
   while (list.children.length < MAX_ROWS) list.appendChild(el('li', 'fd-slot'));
   window.setTimeout(showSaved, SAVED_AFTER);
   ask().catch(showSaved);
   document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || Date.now() - askedAt < STALE) return;
      ask().catch(function () {
         // Keep what is on the page.
      });
   });
})();
