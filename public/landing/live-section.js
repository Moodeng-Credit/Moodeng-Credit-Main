// "Just funded on Moodeng": fills the list with the latest real loans from the public, anonymous
// landing_activity() function (two initials, amount, broad category, minutes to fund, time; no full
// names, no reasons). If the request fails, the rows already in the page stay: one saved day,
// labelled with its date.
// The rows show one at a time, rolling up like a slot reel.
// Loaded by both home pages.
(function () {
   var section = document.querySelector('.live');
   if (!section) return;
   var list = section.querySelector('[data-live-list]');
   var stats = section.querySelector('[data-live-stats]');
   var day = section.querySelector('[data-live-day]');
   // Drawn icons, one stroke weight, instead of emoji (2026-12-06). These strings are fixed; nothing from the feed goes into innerHTML.
   var icons = {
      'Bills and rent': '<path d="M13 2.8L5.5 13.2h5.2L10 21.2l7.6-10.6h-5.3z" />',
      'Business stock': '<path d="M4 9.5l1.4-5h13.2l1.4 5" /><path d="M4 9.5a2.7 2.7 0 0 0 5.33 0 2.7 2.7 0 0 0 5.34 0 2.7 2.7 0 0 0 5.33 0" /><path d="M5.5 12.5V20h13v-7.5M10 20v-4.5h4V20" />',
      'Food and fare': '<path d="M3.5 11.5h17a8.5 8.5 0 0 1-17 0z" /><path d="M9 20.5h6M9.5 8c0-1.2 1-1.4 1-2.6M13.5 8c0-1.2 1-1.4 1-2.6" />',
      'Personal need': '<circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />'
   };
   var ago = function (iso) {
      var minutes = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
      if (minutes < 60) return minutes + ' min ago';
      var hours = Math.round(minutes / 60);
      if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
      var days = Math.round(hours / 24);
      return days + (days === 1 ? ' day ago' : ' days ago');
   };
   var speed = function (minutes) {
      if (minutes <= 90) return 'funded in ' + minutes + ' min';
      if (minutes <= 1440) return 'funded the same day';
      return 'funded';
   };
   var el = function (tag, className, text) {
      var node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
   };
   // One row at a time, rolling up like a slot reel. Starts over whenever the rows change.
   var reelTimer = 0;
   var dots = null;
   var startReel = function () {
      var rows = Array.prototype.slice.call(list.querySelectorAll('.live-row'));
      window.clearInterval(reelTimer);
      if (dots) dots.remove();
      dots = null;
      if (rows.length < 2) return;
      list.classList.add('is-reel');
      rows.forEach(function (row) {
         row.classList.remove('is-in', 'is-on', 'is-off');
      });
      dots = el('div', 'live-reel-dots');
      rows.forEach(function () {
         dots.appendChild(el('i'));
      });
      list.parentNode.insertBefore(dots, list.nextSibling);
      var at = -1;
      var step = function () {
         var last = rows[at];
         at = (at + 1) % rows.length;
         rows.forEach(function (row) {
            row.classList.remove('is-off');
         });
         if (last) {
            last.classList.remove('is-on');
            last.classList.add('is-off');
         }
         rows[at].classList.add('is-on');
         Array.prototype.forEach.call(dots.children, function (dot, i) {
            dot.classList.toggle('is-on', i === at);
         });
      };
      step();
      reelTimer = window.setInterval(step, 2400);
   };
   startReel();
   if (!window.fetch) return;
   fetch('https://qplmmxynzxzkfxtayoqr.supabase.co/rest/v1/rpc/landing_activity', {
      method: 'POST',
      headers: { apikey: 'sb_publishable_iS4m6B9ej4AUhve4pkj29w_5TDEUNzh', 'Content-Type': 'application/json' },
      body: '{}'
   })
      .then(function (response) {
         if (!response.ok) throw new Error('feed ' + response.status);
         return response.json();
      })
      .then(function (data) {
         var rows = (data && data.recent) || [];
         if (!rows.length) throw new Error('empty feed');
         list.textContent = '';
         if (day) day.remove();
         var label = section.querySelector('[data-live-label]');
         var title = section.querySelector('h2');
         if (label) label.textContent = 'Live';
         if (title) title.textContent = 'Just funded on Moodeng.';
         rows.slice(0, 5).forEach(function (row) {
            var item = el('li', 'live-row');
            var icon = el('span', 'live-icon');
            icon.setAttribute('aria-hidden', 'true');
            icon.innerHTML = '<svg viewBox="0 0 24 24">' + (icons[row.kind] || icons['Personal need']) + '</svg>';
            item.appendChild(icon);
            var main = el('div', 'live-main');
            var amount = '$' + Number(row.amount).toFixed(0);
            var kind = String(row.kind).toLowerCase();
            main.appendChild(el('b', '', row.initials ? row.initials + ' got ' + amount + ' for ' + kind : amount + ' for ' + kind));
            main.appendChild(el('span', '', speed(Number(row.minutes_to_fund))));
            item.appendChild(main);
            item.appendChild(el('span', 'live-when', ago(row.funded_at)));
            list.appendChild(item);
         });
         startReel();
         var chips = [];
         if (data.funded_last_30_days >= 20) chips.push(data.funded_last_30_days + ' loans funded in the last 30 days');
         if (data.due_total >= 20) chips.push(Math.floor((100 * data.due_repaid) / data.due_total) + '% of due loans paid back');
         if (data.median_minutes_to_fund > 0 && data.median_minutes_to_fund <= 120) chips.push('Typical wait: ' + data.median_minutes_to_fund + ' min');
         if (chips.length && stats) {
            stats.textContent = '';
            chips.forEach(function (text) {
               stats.appendChild(el('span', '', text));
            });
         }
      })
      .catch(function () {
         // Keep the saved day that is already in the page.
      });
})();
