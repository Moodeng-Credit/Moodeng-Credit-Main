// "Just funded on Moodeng": fills the list with the latest real loans from the public, anonymous
// landing_activity() function (two initials, amount, broad category, minutes to fund, time; no full
// names, no reasons). If the request fails, the rows already in the page stay: one saved day,
// labelled with its date.
// Loaded by both home pages.
(function () {
   var section = document.querySelector('.live');
   if (!section || !window.fetch) return;
   var list = section.querySelector('[data-live-list]');
   var stats = section.querySelector('[data-live-stats]');
   var day = section.querySelector('[data-live-day]');
   var icons = { 'Bills and rent': '💡', 'Business stock': '🏪', 'Food and fare': '🍚', 'Personal need': '🙂' };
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
         rows.slice(0, 5).forEach(function (row, i) {
            var item = el('li', 'live-row');
            item.appendChild(el('span', 'live-icon', icons[row.kind] || '🙂'));
            var main = el('div', 'live-main');
            var amount = '$' + Number(row.amount).toFixed(0);
            var kind = String(row.kind).toLowerCase();
            main.appendChild(el('b', '', row.initials ? row.initials + ' got ' + amount + ' for ' + kind : amount + ' for ' + kind));
            main.appendChild(el('span', '', speed(Number(row.minutes_to_fund))));
            item.appendChild(main);
            item.appendChild(el('span', 'live-when', ago(row.funded_at)));
            list.appendChild(item);
            window.setTimeout(function () {
               item.classList.add('is-in');
            }, 120 + i * 130);
         });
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
