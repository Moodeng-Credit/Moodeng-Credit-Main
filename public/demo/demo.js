// moodeng.app/demo: the clickable demo we send to companies (2026-12-22).
// One payday, told from both sides. All state lives in memory: nothing is saved, sent or measured.
// The screens and words follow the real company page (src/components/agency) and the staff card in the app.
// Nothing here checks prefers-reduced-motion: George's Mac has it on and the demo must still move.
(function () {
   'use strict';
   var root = document.getElementById('demo');
   if (!root) return;

   // ── Small helpers ─────────────────────────────────────────────────────────────────────────────
   var esc = function (text) {
      return String(text).replace(/[&<>"']/g, function (c) {
         return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
   };
   var icon = function (id, cls) {
      return '<svg class="ico ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#' + id + '"/></svg>';
   };
   var stamp = function (cls) {
      return '<span class="stamp ' + (cls || '') + '"><svg class="stamp-bg" aria-hidden="true"><use href="#seal"/></svg>' + icon('tick') + '</span>';
   };
   var grouped = function (text) { return text.replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
   var dollars = function (n) { return '$' + grouped(n.toFixed(2)); };
   // Lists are in pesos, except for a company that pays in USDC.
   var inPesos = function () { return state.way !== 'usdc'; };
   var money = function (n) { return inPesos() ? '₱' + grouped(String(Math.round(n))) : dollars(n); };
   var initials = function (name) {
      var words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
      return ((words[0] || 'Y')[0] + (words[1] ? words[1][0] : '')).toUpperCase();
   };
   var theirs = function (name) {
      return name + (/s$/i.test(name) ? '’' : '’s');
   };

   // ── Days: the next payday (15th or 30th), Manila time, never closer than 3 days ───────────────
   var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
   var DAY = 86400000;
   var shifted = new Date(Date.now() + 8 * 3600000);
   var today = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
   var payday = (function () {
      for (var i = 3; i < 40; i += 1) {
         var d = new Date(today + i * DAY);
         var last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
         if (d.getUTCDate() === 15 || d.getUTCDate() === Math.min(30, last)) return d.getTime();
      }
      return today + 15 * DAY;
   })();
   var longDay = function (t) {
      var d = new Date(t);
      return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()];
   };
   var shortDay = function (t) {
      var d = new Date(t);
      return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()].slice(0, 3);
   };

   // ── Sample people. Only Kristine's row changes. ───────────────────────────────────────────────
   var LOAN = 15;
   var BACK = 16.5;
   var PEOPLE = [
      { key: 'kristine', name: 'Kristine Dizon', usd: 310, php: 20000, owes: BACK },
      { key: 'paolo', name: 'Paolo Santos', usd: 420, php: 27000, owes: 27.5 },
      { key: 'joy', name: 'Joy Ramos', usd: 295, php: 19000, owes: 16.5 },
      { key: 'ben', name: 'Ben Aquino', usd: 330, php: 21000, owes: 0 }
   ];
   // Pesos to 1 dollar, and the limits to try: the most from one person's pay, each payday.
   var RATE = 64.24;
   var LIMITS = [1000, 2000, 3000, 0];
   var CODE = 'NW7K-4M2Q';

   // ── How a company pays today. `by`: what they do with the list ('copy' | 'auto'). ─────────────
   var WAYS = {
      sheet: {
         name: 'Google Sheets or Excel', icon: 'sheet', by: 'copy', pane: 'Your sheet',
         line: 'You keep your sheet. Our list goes in as one more column.',
         steps: ['Copy the payday list', 'Paste it next to each person’s pay', 'Send us one transfer'],
         list: 'Copy the list and paste it into your sheet. It is one more column.',
         listed: 'Pasted. Each person’s pay is already less their repayment.',
         kept: 'You kept your sheet and added one column.',
         work: 'Confirm once. Paste one list. Send one transfer.'
      },
      software: {
         name: 'Payroll software', icon: 'software', by: 'copy', pane: 'Your payroll software',
         line: 'You keep your software. Each repayment goes in as a deduction, like any other.',
         steps: ['Copy the payday list', 'Add each amount as a deduction', 'Send us one transfer'],
         list: 'Copy the list and add each amount as a deduction, like any other.',
         listed: 'Added. Your next payroll run takes each repayment out.',
         kept: 'You kept your software and added one deduction.',
         work: 'Confirm once. Add one deduction. Send one transfer.'
      },
      wise: {
         name: 'Wise or Payoneer', icon: 'send', by: 'copy', pane: 'Your payments',
         line: 'You keep paying there. Each payment goes out less the repayment.',
         steps: ['Copy the payday list', 'Pay each person less their amount', 'Send us one transfer'],
         list: 'Copy the list. Each payment goes out less the amount on it.',
         listed: 'Done. The payments are ready, and one line is for us.',
         kept: 'You kept paying where you pay today, with one more line.',
         work: 'Confirm once. Copy one list. Send one transfer.'
      },
      bank: {
         name: 'Bank transfer', icon: 'bank', by: 'copy', pane: 'Your transfers',
         line: 'You keep your bank. Each transfer goes out less the repayment.',
         steps: ['Copy the payday list', 'Pay each person less their amount', 'Send us one transfer'],
         list: 'Copy the list. Each transfer goes out less the amount on it.',
         listed: 'Done. The transfers are ready, and one line is for us.',
         kept: 'You kept your bank, with one more line on payday.',
         work: 'Confirm once. Copy one list. Send one transfer.'
      },
      usdc: {
         name: 'USDC', icon: 'coin', by: 'auto', pane: 'Your USDC payouts',
         line: 'You pay in USDC. Each repayment comes out by itself on payday.',
         steps: ['See the payday list', 'Pay staff in USDC, to their Moodeng wallet', 'Nothing to send us'],
         list: 'Nothing to copy. You pay in USDC to their Moodeng wallets, and each repayment comes out by itself.',
         listed: 'This is what payday looks like. You pay the full amount and do nothing else.',
         kept: 'You pay in USDC. Repayments come out by themselves.',
         work: 'Confirm once. The rest happens by itself.'
      },
      platform: {
         name: 'Our own platform', icon: 'platform', by: 'auto', together: true, pane: 'Your platform',
         line: 'Your staff and paydays are already in your platform. We build the link with you, so the list shows up there.',
         steps: ['We connect it with you once', 'The list shows up in your platform', 'Send us one transfer'],
         list: 'Nothing to copy. The list shows up inside your own platform. We build this link with you.',
         listed: 'Each repayment sits next to the person’s pay, in your own screens.',
         kept: 'It all happens inside your own platform. We build that link with you.',
         work: 'Confirm once. Send one transfer.'
      }
   };
   var WAY_KEYS = Object.keys(WAYS);

   // ── The steps. `flag` = what is true once the step's one action has happened. ─────────────────
   var STEPS = [
      { id: 'way', nav: 'How you pay' },
      {
         id: 'join', nav: 'Staff join', flag: 'joined', side: 'phone',
         title: 'Your staff join with a code.',
         text: 'You give them one code. Kristine typed it in the Moodeng app. She reads what she agrees to, then taps <b>I agree</b>.',
         done: 'She agreed, and she can turn it off any time. Now your page asks you to confirm her.'
      },
      {
         id: 'confirm', nav: 'You confirm', flag: 'confirmed', side: 'company', tab: 'staff',
         title: 'You confirm they work with you.',
         text: 'Tap <b>Confirm</b>. It is one more signal for us. We still check every person ourselves.',
         done: 'Done, and only once per person.', limit: ' You can also set a limit: the most that comes out of one person’s pay.'
      },
      {
         id: 'borrow', nav: 'They borrow', flag: 'borrowed', side: 'phone',
         title: 'They borrow from us, not from you.',
         text: 'Kristine needs $15 until payday. We check her ID, payslip, account history and a short video. Tap <b>Ask for $15</b>.',
         done: 'We said yes to her. Not everyone gets a yes. It is our own money, so nothing left your cash, and what she pays back is now on your payday list.'
      },
      {
         id: 'list', nav: 'Payday list', flag: 'copied', side: 'company', tab: 'lists', title: 'One list before payday.'
      },
      {
         id: 'late', nav: 'Late pay', flag: 'moved', side: 'company', tab: 'lists',
         title: 'Your client pays you late?',
         text: 'Tap <b>Pay will be late</b> and pick the new day.',
         done: 'Every date on the list moved with it. Your staff are not marked late because a client was.'
      },
      {
         id: 'send', nav: 'One transfer', flag: 'sent', side: 'company', tab: 'lists',
         title: 'One transfer closes the list.',
         text: 'Take the amounts from pay and send us one total, in pesos. Then tap <b>Mark as sent</b>.',
         done: 'When it lands, each person is paid up. Kristine gets her first on-time stamp.'
      },
      { id: 'both', nav: 'What you both get', title: 'What you both get.' }
   ];
   var LAST = STEPS.length - 1;

   var params = new URLSearchParams(window.location.search);
   var clean = function (name) {
      return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
   };
   var state = {
      company: clean(params.get('for')),
      way: WAYS[params.get('pay')] ? params.get('pay') : 'sheet',
      at: 0, tab: 'staff', view: 'phone', popup: false, checking: false, toast: '',
      // 0 = no limit. A list that was sent keeps the limit it was sent with.
      limit: 3000, sentLimit: 3000, picking: false,
      joined: false, confirmed: false, borrowed: false, copied: false, moved: 0, sent: false, landed: false
   };
   var timers = [];
   var later = function (ms, fn) { timers.push(window.setTimeout(fn, ms)); };
   var stopTimers = function () { timers.forEach(window.clearTimeout); timers = []; };

   var company = function () { return state.company || 'Northwind Support Co.'; };
   var way = function () { return WAYS[state.way]; };
   var step = function () { return STEPS[state.at]; };
   var isDone = function () { return !step().flag || Boolean(state[step().flag]); };
   var listDay = function () { return state.moved || payday; };
   var onList = function () {
      return PEOPLE.filter(function (p) { return p.owes && (p.key !== 'kristine' || state.borrowed); });
   };
   var total = function () {
      return onList().reduce(function (sum, p) { return sum + takes(p); }, 0);
   };
   // What comes out of a person's pay: whole pesos, never more than the limit. They pay the rest themselves.
   var takes = function (p) {
      if (!inPesos()) return p.owes;
      var limit = state.sent ? state.sentLimit : state.limit;
      var whole = Math.round(p.owes * RATE);
      return limit ? Math.min(whole, limit) : whole;
   };
   var rest = function (p) {
      var whole = Math.round(p.owes * RATE);
      return !inPesos() || takes(p) === whole ? 0 : p.owes - Math.round(takes(p) / RATE * 100) / 100;
   };
   var payOf = function (p) { return inPesos() ? p.php : p.usd; };

   var words = function () {
      var s = step();
      var auto = way().by === 'auto';
      if (s.id === 'list') return { title: s.title, text: way().list, done: way().listed };
      if (s.id === 'send' && state.way === 'usdc') {
         return {
            title: 'Payday closes the list by itself.',
            text: 'You pay in USDC, so there is nothing to send us. Tap <b>Show me</b> to jump to payday.',
            done: s.done.replace('When it lands, each', 'Each')
         };
      }
      return { title: s.title, text: s.text, done: s.done + (s.limit && inPesos() ? s.limit : ''), auto: auto };
   };

   // ── The company's page ────────────────────────────────────────────────────────────────────────
   var avatar = function (name) { return '<span class="ava" aria-hidden="true">' + esc(initials(name)) + '</span>'; };

   function staffTab() {
      var waiting = state.joined && !state.confirmed;
      var rows = PEOPLE.filter(function (p) { return p.key !== 'kristine' || state.joined; }).map(function (p) {
         var asks = p.key === 'kristine' && !state.confirmed;
         return '<li' + (p.key === 'kristine' ? ' class="is-new"' : '') + '>' + avatar(p.name) +
            '<span class="who">' + p.name + '<small>' + (asks ? 'Asked today' : 'Paid on the 15th and the 30th') + '</small></span>' +
            (asks
               ? '<span class="acts"><button type="button" class="btn btn--go" data-act="confirm">Confirm</button><button type="button" class="btn" data-act="notus">Not with us</button></span>'
               : '<span class="pill pill--ok">' + icon('tick') + 'Confirmed</span>') + '</li>';
      }).join('');
      return '<div class="facts' + (inPesos() ? '' : ' facts--one') + '"><div class="card fact"><small>Staff code</small><b class="fact-code">' + CODE + '</b><span>Your staff type this in the app to ask you.</span></div>' + limitCard() + '</div>' +
         '<div class="card"><div class="head"><b>Staff</b>' + (waiting ? '<span class="pill pill--due">1 waiting for you</span>' : '<span class="pill pill--ok">All confirmed</span>') + '</div>' +
         '<ul class="rows">' + rows + '</ul></div>';
   }

   // The most that comes out of one person's pay on one payday. Paying in USDC: each repayment comes out whole.
   function limitCard() {
      if (!inPesos()) return '';
      return '<div class="card fact fact--limit"><small>Most from one person’s pay</small><b>' + (state.limit ? money(state.limit) : 'No limit') + '</b>' +
         '<button type="button" class="btn" data-act="limit" aria-expanded="' + state.picking + '">Change</button>' +
         (state.picking
            ? '<p class="limits">' + LIMITS.map(function (n) {
                 return '<button type="button" class="btn" data-act="pick" data-n="' + n + '" aria-pressed="' + (n === state.limit) + '">' + (n ? money(n) : 'No limit') + '</button>';
              }).join('') + '</p>'
            : '') +
         '<span>Each payday. They pay the rest themselves.</span></div>';
   }

   function listsTab() {
      var usdc = state.way === 'usdc';
      var days = Math.round((listDay() - today) / DAY);
      var chip = state.sent
         ? '<span class="pill pill--ok">' + icon('tick') + (state.landed ? 'Paid' : 'Sent') + '</span>'
         : '<span class="pill pill--due">Due in ' + days + ' days</span>';
      var date = (state.moved ? '<s>' + longDay(payday) + '</s>' : '') + '<b>' + longDay(listDay()) + '</b>';
      var rows = onList().map(function (p) {
         return '<li' + (p.key === 'kristine' ? ' class="is-new"' : '') + '>' + avatar(p.name) + '<span class="who">' + p.name + '<small>' +
            (state.landed ? 'Paid' : usdc ? 'Comes out by itself' : state.sent ? 'Taken from pay' : 'Take from pay') + '</small></span><span class="amt">' + money(takes(p)) +
            (inPesos() ? '<small>' + dollars(p.owes - rest(p)) + '</small>' : '') + '</span></li>';
      }).join('');
      var popup = state.popup && !state.moved
         ? '<div class="popup"><b>New payday</b><p>' + [1, 2, 3, 4].map(function (n) {
              return '<button type="button" class="btn" data-act="day" data-n="' + n + '">' + shortDay(payday + n * DAY) + '</button>';
           }).join('') + '</p></div>'
         : '';
      var tools = '';
      if (!state.sent) {
         if (way().by === 'copy') tools += '<button type="button" class="btn" data-act="copy">' + icon(state.copied ? 'tick' : 'copy') + (state.copied ? 'Copied' : 'Copy list') + '</button>';
         if (!state.moved) tools += '<button type="button" class="btn" data-act="late" aria-expanded="' + state.popup + '">Pay will be late</button>';
      }
      var title = usdc ? 'Comes out by itself' : state.sent ? 'Sent to Moodeng' : 'Send to Moodeng';
      return '<div class="card"><p class="next"><b>' + title + '</b>' + chip + '</p>' +
         '<div class="sum"><p class="big">' + money(total()) + '</p><p class="by"><small>Payday</small>' + date + '</p></div>' +
         '<p class="fine">' + (usdc ? 'You pay in USDC, so there is nothing to send.' : '₱' + RATE + ' to $1, fixed for this list') + '</p>' +
         (usdc || state.sent ? '' : '<button type="button" class="gold" data-act="send">Mark as sent</button>') +
         (tools ? '<div class="tools">' + tools + '</div>' : '') + popup + '</div>' +
         '<div class="card"><div class="head"><b>Payday list</b></div><ul class="rows">' + rows + '</ul></div>' +
         (usdc || state.sent ? '' : '<p class="fine fine--foot">One transfer for the whole list. Your Moodeng contact gives you the account to send to.</p>');
   }

   function activityTab() {
      var log = [];
      var add = function (yes, text) { if (yes) log.unshift(text); };
      add(true, 'You confirmed Ben Aquino');
      add(state.joined, 'Kristine Dizon asked you to confirm them');
      add(state.confirmed, 'You confirmed Kristine Dizon');
      add(inPesos() && state.limit !== 3000, state.limit ? 'You set a limit: ' + money(state.limit) + ' from one person’s pay, each payday' : 'You took the limit off');
      add(state.moved, 'You moved payday to ' + longDay(state.moved));
      add(state.sent && state.way !== 'usdc', 'You marked ' + money(total()) + ' as sent');
      add(state.landed, state.way === 'usdc' ? 'Repayments came out on payday, ' + money(total()) : money(total()) + ' landed at Moodeng');
      return '<div class="card"><div class="head"><b>Activity</b></div><ul class="log">' + log.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>';
   }

   function companyPane() {
      var tabs = [['staff', 'Staff'], ['lists', 'Payday lists'], ['activity', 'Activity']];
      var body = state.tab === 'staff' ? staffTab() : state.tab === 'lists' ? listsTab() : activityTab();
      return '<div class="win"><p class="bar"><i></i><i></i><i></i><span class="url">' + icon('lock') + 'moodeng.app/company</span></p>' +
         '<div class="scene"><i>' + esc(initials(company())) + '</i><p><b>' + esc(company()) + '</b><span>Paid on the 15th and the 30th</span></p>' +
         '<img src="/dashboard-v2/moodeng-rookie-2.png" alt="" width="96" height="96" /></div>' +
         '<div class="sheet"><div class="tabs" role="group" aria-label="Your page">' + tabs.map(function (t) {
            var badge = t[0] === 'staff' && state.joined && !state.confirmed ? '<em>1</em>' : '';
            return '<button type="button" data-act="tab" data-tab="' + t[0] + '" aria-pressed="' + (state.tab === t[0]) + '">' + t[1] + badge + '</button>';
         }).join('') + '</div>' +
         '<div class="win-body" data-scroll="win">' + body + '<p class="never">' + icon('hidden') + 'You never see why they borrow.</p></div></div>' +
         (state.toast ? '<p class="toast" role="status">' + icon('tick') + '<span>' + esc(state.toast) + '</span></p>' : '') + '</div>';
   }

   // Her loan on her phone: all of it, what comes out of her pay, and what a limit leaves for her to pay.
   function payBack(day) {
      var her = PEOPLE[0];
      var left = rest(her);
      var line = function (dt, dd) { return '<div><dt>' + dt + '</dt><dd>' + dd + '</dd></div>'; };
      return '<dl class="ph-foot">' + line('You pay back', dollars(her.owes)) +
         line('Out of your pay, ' + shortDay(day), money(takes(her))) + (left ? line('You pay yourself', dollars(left)) : '') + '</dl>';
   }

   // ── Kristine's phone ──────────────────────────────────────────────────────────────────────────
   function phonePane() {
      var name = esc(company());
      var body;
      if (!state.joined) {
         body = '<p class="ph-code"><span>Staff code</span><b>' + CODE + '</b></p><h3>' + name + '</h3><p class="ph-label">Read this first</p>' +
            '<p class="ph-read">' + (state.way === 'usdc' ? 'I agree that each Moodeng repayment comes out of my Moodeng wallet by itself when ' + name + ' pays me on payday.' : 'I agree that ' + name + ' takes each Moodeng repayment from my pay on payday and sends it to Moodeng. If ' + name + ' limits how much comes out on one payday, I pay the rest myself.') + ' They see my name, the amount and the date. Never why I borrow, my papers or my record. If my pay is late or not enough, I still pay Moodeng myself. I can turn this off at any time.</p>' +
            '<button type="button" class="ph-btn" data-act="join">I agree</button>';
      } else if (!state.confirmed) {
         body = '<div class="ph-mid"><span class="ph-wait">' + icon('clock') + '</span><h3>Waiting for your company</h3><p>' + name + ' confirms that you work there.</p></div>';
      } else if (state.checking) {
         body = '<div class="ph-mid"><span class="ph-wait is-busy">' + icon('clock') + '</span><h3>Checking your papers</h3><p>Moodeng looks at every paper before saying yes or no.</p></div>';
      } else if (!state.borrowed) {
         body = '<h3>Borrow until payday</h3><p class="ph-big">$15</p>' +
            '<dl><div><dt>You pay back</dt><dd>$16.50</dd></div><div><dt>On payday</dt><dd>' + shortDay(payday) + '</dd></div></dl>' +
            '<p class="ph-label">Your papers</p><ul class="ph-papers"><li>' + icon('tick') + 'ID</li><li>' + icon('tick') + 'Payslip</li><li>' + icon('tick') + 'Account history</li><li>' + icon('tick') + 'Short video</li></ul>' +
            '<button type="button" class="ph-btn" data-act="borrow">Ask for $15</button>';
      } else if (state.landed) {
         body = '<div class="ph-mid ph-mid--won">' + stamp('stamp--xl') + '<h3>Paid on time</h3><p class="ph-say">1 loan repaid. 1 on time.</p><p>This record is yours. You choose who sees it.</p></div>';
      } else if (state.moved) {
         body = '<div class="ph-mid"><span class="ph-wait">' + icon('clock') + '</span><h3>New date: ' + longDay(state.moved) + '</h3><p>' + theirs(name) + ' payday moved, so your due date moved too. You are not late.</p></div>' +
            payBack(state.moved);
      } else {
         body = '<div class="ph-mid"><span class="ph-yes">' + icon('tick') + '</span><h3>$15.00 is on its way</h3><p>Lent by Moodeng.</p></div>' +
            payBack(payday);
      }
      return '<div class="phone"><p class="ph-top"><img src="/landing/assets/brand/moodeng-logo-small.png" alt="" width="24" height="24" />Moodeng<span aria-hidden="true">KD</span></p><div class="ph-body">' + body + '</div></div>';
   }

   // ── The company's own system: where the list lands ────────────────────────────────────────────
   function systemPane() {
      var on = state.copied;
      var head = '<p class="bar"><i></i><i></i><i></i><span class="url">' + (state.way === 'platform' ? esc(company()) + ' platform' : esc(way().pane)) + '</span></p>';
      var people = PEOPLE;
      var body;
      if (state.way === 'sheet') {
         body = '<table class="grid"><thead><tr><th></th><th>A</th><th>B</th><th>C</th><th>D</th></tr></thead><tbody>' +
            '<tr class="grid-h"><th>1</th><td>Name</td><td>Pay</td><td class="new">' + (on ? '<span>Moodeng</span>' : '') + '</td><td>They get</td></tr>' +
            people.map(function (p, i) {
               return '<tr style="--i:' + (i + 1) + '"><th>' + (i + 2) + '</th><td>' + p.name.split(' ')[0] + '</td><td>' + grouped(String(p.php)) + '</td><td class="new">' +
                  (on && p.owes ? '<span>' + grouped(String(takes(p))) + '</span>' : '') + '</td><td>' + grouped(String(p.php - (on && p.owes ? takes(p) : 0))) + '</td></tr>';
            }).join('') +
            [6, 7, 8].map(function (n) { return '<tr><th>' + n + '</th><td></td><td></td><td class="new"></td><td></td></tr>'; }).join('') + '</tbody></table>';
      } else {
         var pays = state.way === 'wise' || state.way === 'bank';
         var usdc = state.way === 'usdc';
         var title = pays ? 'To send, ' + shortDay(payday) : usdc ? 'Paid out, ' + shortDay(payday) : 'Payroll, ' + shortDay(payday);
         body = '<div class="sys"><p class="sys-h"><b>' + title + '</b><span>' + people.length + ' people</span></p><ul>' + people.map(function (p, i) {
            var minus = on && p.owes
               ? '<small class="cut" style="--i:' + (i + 1) + '">' + (usdc ? money(takes(p)) + ' goes back by itself' : pays ? 'Less ' + money(takes(p)) + ' for Moodeng' : 'Deduction, Moodeng: ' + money(takes(p))) + '</small>'
               : '<small>' + (usdc ? 'USDC' : 'Full pay') + '</small>';
            return '<li><span class="who">' + p.name + minus + '</span><span class="amt">' + money(payOf(p) - (on && !usdc && p.owes ? takes(p) : 0)) + '</span></li>';
         }).join('') +
            (on && pays ? '<li class="to-us cut" style="--i:5"><span class="who">Moodeng Credit<small>One transfer for the whole list</small></span><span class="amt">' + money(total()) + '</span></li>' : '') +
            '</ul></div>';
      }
      return '<div class="win win--sys">' + head + body + (state.way === 'platform' ? '<p class="together">We build this link with you. Your screens will look like yours.</p>' : '') + '</div>';
   }

   // ── Start: name, how you pay, and what that connection looks like ─────────────────────────────
   function connection() {
      var w = way();
      return '<div class="link-pic"><div class="node"><span class="node-i">' + icon(w.icon) + '</span><b>' + esc(company()) + '</b><small>' + w.name + '</small></div>' +
         '<div class="wires"><p class="wire wire--in"><i></i><span>Payday list</span><small>Name, amount, date</small></p><p class="wire wire--out"><i></i><span>' + (state.way === 'usdc' ? 'Repayments' : 'One transfer') + '</span><small>' + (state.way === 'usdc' ? 'Come out by themselves' : 'For the whole list') + '</small></p></div>' +
         '<div class="node node--us"><img src="/demo/hippo-letter.png" alt="" width="104" height="104" /><b>Moodeng</b><small>Checks and lends</small></div></div>' +
         '<div class="link-card"><p class="link-line">' + w.line + '</p><ol class="link-steps">' + w.steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>' +
         '<p class="link-note">' + (w.together ? 'This one is not ready-made. We build it with you.' : 'Nothing to install.') + '</p></div>';
   }
   function startScreen() {
      return '<section class="start"><div class="start-form"><p class="logo"><img src="/landing/assets/brand/moodeng-logo-small.png" alt="" width="36" height="36" />Moodeng Credit</p>' +
         '<h1>Try Moodeng with your own company.</h1>' +
         '<p class="start-sub">We lend your staff in the Philippines a little until payday. It is our money, not yours. Each on-time repayment goes on a credit record they keep. It is free for your company.</p>' +
         '<form data-start><label for="co-name">Your company’s name</label><input id="co-name" type="text" maxlength="40" autocomplete="off" placeholder="Northwind Support Co." value="' + esc(state.company) + '" />' +
         '<fieldset><legend>How do you pay your staff today?</legend><div class="ways">' + WAY_KEYS.map(function (k) {
            return '<label class="way"><input type="radio" name="way" value="' + k + '"' + (k === state.way ? ' checked' : '') + ' /><span>' + icon(WAYS[k].icon) + WAYS[k].name + '</span></label>';
         }).join('') + '</div></fieldset>' +
         '<button type="submit" class="go">Start the demo' + icon('arrow') + '</button></form>' +
         '<p class="start-fine">Sample people and amounts. Not everyone who asks is approved. What you type stays on this page.</p></div>' +
         '<div class="start-pic"><h2>How it connects</h2><div data-link aria-live="polite">' + connection() + '</div></div></section>';
   }

   // ── The guide ─────────────────────────────────────────────────────────────────────────────────
   var mail = function () {
      var body = 'Hi, we tried the demo. We pay our staff with: ' + way().name + '.\n\nHow many staff we have: ';
      return 'mailto:support@moodeng.app?subject=' + encodeURIComponent('Moodeng for ' + (state.company || 'our company')) + '&body=' + encodeURIComponent(body);
   };
   function guide() {
      var done = isDone();
      var w = words();
      var last = state.at === LAST;
      var now = '<div class="now"><h2 tabindex="-1" data-title>' + w.title + '</h2>' +
         '<p aria-live="polite">' + (last ? 'That was one payday. Tell us how many staff you have, and we set up your page together in one call.' : done ? w.done : w.text) + '</p><div class="now-act">' +
         (last
            ? '<a class="go" href="' + esc(mail()) + '">Talk to us' + icon('arrow') + '</a><button type="button" class="quiet" data-act="again">Start again</button>'
            : '<button type="button" class="go" data-act="next">' + (done ? 'Next' : 'Show me') + icon('arrow') + '</button><button type="button" class="quiet" data-act="back">Back</button>') +
         '</div>' + (last ? '<p class="write">Or write to <b>support@moodeng.app</b></p>' : '') + '</div>';
      var list = STEPS.map(function (s, i) {
         var cls = i === state.at ? 'is-now' : i < state.at ? 'is-past' : '';
         var mark = i < state.at || (i === state.at && (done || last)) ? stamp() : '<span class="dot"></span>';
         return '<li class="' + cls + '"><button type="button" data-act="go" data-n="' + i + '"' + (i === state.at ? ' aria-current="step"' : '') + '>' + mark + (s.id === 'send' && state.way === 'usdc' ? 'Payday' : s.nav) + '</button>' + (i === state.at ? now : '') + '</li>';
      }).join('');
      return '<aside class="rail"><p class="logo"><img src="/landing/assets/brand/moodeng-logo-small.png" alt="" width="32" height="32" />Moodeng Credit<span class="sample">Sample</span></p>' +
         '<ol class="steps">' + list + '</ol><p class="rail-fine">Made-up people and amounts. Nothing is saved. Not everyone who asks is approved.</p></aside>';
   }

   // ── What you both get ─────────────────────────────────────────────────────────────────────────
   function bothPane() {
      var row = function (b, t) { return '<li>' + icon('tick') + '<span><b>' + b + '</b>' + t + '</span></li>'; };
      return '<div class="both"><section class="both-you"><h3>' + esc(company()) + '</h3><ul>' +
         row('It is free.', 'Your staff pay 10% per loan. You pay nothing.') +
         row('You stop being the bank.', 'They ask us for a loan, not you for an advance. Nothing leaves your cash.') +
         row('Your payroll stays as it is.', way().kept) +
         (inPesos() ? row('You set the limit.', 'You choose the most that comes out of one person’s pay. They pay the rest themselves.') : '') +
         row('A late client is easier.', 'You move the payday, and every date moves with it.') + '</ul>' +
         '<div class="record record--work"><p>Your work for this payday</p><p class="record-say">' + way().work + '</p></div></section>' +
         '<section class="both-staff"><h3>Your staff</h3><ul>' +
         row('Money for the gap before payday.', 'One clear cost, shown before they ask.') +
         row('A credit record that is theirs.', 'It goes with them if they leave you. They can show it to a landlord or a lender.') +
         row('A fair lender, not an illegal OLA.', 'We check their papers. We never touch their phone contacts.') +
         row('Their reasons stay private.', 'You see a name, an amount and a date. Nothing else.') + '</ul>' +
         '<div class="record"><p><span class="ava">KD</span><span class="who">Kristine Dizon<small>Building since ' + MONTHS[new Date(listDay()).getUTCMonth()] + ' ' + new Date(listDay()).getUTCFullYear() + '</small></span></p><p class="record-say">1 loan repaid. <mark>1 on time.</mark></p><p class="record-seals">' + stamp() + '<i></i><i></i><i></i><i></i><i></i></p></div></section></div>';
   }

   // ── Put it on the screen ──────────────────────────────────────────────────────────────────────
   var other = function () { return step().id === 'list' ? 'system' : 'phone'; };
   function stage() {
      if (state.at === LAST) return '<div class="stage stage--both">' + bothPane() + '</div>';
      var second = other();
      var label = second === 'system' ? way().pane : 'Kristine’s phone';
      return '<div class="stage" data-view="' + state.view + '" data-second="' + second + '"><div class="switch" role="group" aria-label="Whose side">' +
         '<button type="button" data-act="view" data-view="company" aria-pressed="' + (state.view === 'company') + '">Your page</button>' +
         '<button type="button" data-act="view" data-view="' + second + '" aria-pressed="' + (state.view === second) + '">' + label + '</button></div>' +
         '<section class="pane pane--company" aria-label="Your page"><p class="pane-l">Your page</p>' + companyPane() + '</section>' +
         '<section class="pane pane--second" aria-label="' + esc(label) + '"><p class="pane-l">' + label + '</p>' + (second === 'system' ? systemPane() : phonePane()) + '</section></div>';
   }

   // The one thing to tap next gets the glow.
   function target() {
      if (state.at === LAST || state.at === 0 || isDone()) return null;
      var id = step().id;
      var pick = { join: 'join', confirm: 'confirm', borrow: 'borrow', list: 'copy', late: state.popup ? 'day' : 'late', send: 'send' }[id];
      return root.querySelector('.stage [data-act="' + pick + '"]' + (pick === 'day' ? '[data-n="3"]' : ''));
   }

   function draw(focus) {
      var active = document.activeElement;
      var key = active && active.dataset && active.dataset.act ? active : null;
      var again = key ? '[data-act="' + key.dataset.act + '"]' + (key.dataset.n ? '[data-n="' + key.dataset.n + '"]' : '') + (key.dataset.tab ? '[data-tab="' + key.dataset.tab + '"]' : '') : '';
      var rail = root.querySelector('.rail');
      var railTop = rail ? rail.scrollTop : 0;
      var page = root.querySelector('[data-scroll]');
      var pageTop = page && !focus ? page.scrollTop : 0;
      root.dataset.screen = state.at === 0 ? 'start' : 'tour';
      root.innerHTML = state.at === 0 ? startScreen() : guide() + stage();
      if (state.at === 0) return;
      if (root.querySelector('.rail')) root.querySelector('.rail').scrollTop = railTop;
      var glow = target();
      page = root.querySelector('[data-scroll]');
      if (page) page.scrollTop = pageTop;
      if (glow) {
         glow.classList.add('glow');
         var box = glow.closest('.win-body, .ph-body');
         var below = box ? glow.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 16 : 0;
         if (below > 0) box.scrollTop += below;
      }
      if (focus) {
         window.scrollTo(0, 0);
         var title = root.querySelector('[data-title]');
         if (title) title.focus({ preventScroll: true });
      } else if (again && root.querySelector(again)) {
         root.querySelector(again).focus({ preventScroll: true });
      }
   }

   // ── Moves ─────────────────────────────────────────────────────────────────────────────────────
   var FLAGS = STEPS.map(function (s) { return s.flag; });
   function go(n, fromHistory) {
      stopTimers();
      window.clearTimeout(toastTimer);
      state.at = Math.max(0, Math.min(LAST, n));
      if (!fromHistory) window.history.pushState({ at: state.at }, '');
      // Everything before this step has happened; this step and the ones after it have not.
      FLAGS.forEach(function (flag, i) {
         if (!flag) return;
         var yes = i < state.at;
         // A payday only moves if someone moved it.
         if (flag === 'sent' && yes && !state.sent) state.sentLimit = state.limit;
         state[flag] = flag === 'moved' ? (yes ? state.moved : 0) : yes;
      });
      state.landed = state.sent;
      state.popup = false;
      state.picking = false;
      state.checking = false;
      state.toast = '';
      if (step().tab) state.tab = step().tab;
      if (step().side) state.view = step().side;
      draw(true);
      // Nothing to tap for these two: the list arrives by itself.
      if (step().id === 'list' && way().by === 'auto') later(1100, function () { act('copy'); });
   }
   var toastTimer = 0;
   function toast(text) {
      state.toast = text;
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(function () { state.toast = ''; draw(); }, 3600);
   }
   // An action can be tapped on either side at any time: the guide follows it.
   function follow(id) {
      var i = STEPS.findIndex(function (s) { return s.id === id; });
      if (i !== state.at) go(i);
   }
   function copyText() {
      var text = onList().map(function (p) { return p.name + '\t' + takes(p); }).join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
   }

   function act(name, el) {
      switch (name) {
         case 'go': return go(Number(el.dataset.n));
         case 'back': return go(state.at - 1);
         case 'again': return go(0);
         case 'next': return isDone() ? go(state.at + 1) : showMe();
         case 'view': state.view = el.dataset.view; return draw();
         case 'tab': state.tab = el.dataset.tab; return draw();
         case 'limit': state.picking = !state.picking; return draw();
         case 'pick':
            state.limit = Number(el.dataset.n);
            state.picking = false;
            toast(state.limit ? 'Saved: at most ' + money(state.limit) + ' per person, each payday.' : 'No limit. Your open lists show the full amounts.');
            return draw();
         case 'join': follow('join'); state.joined = true; state.tab = 'staff'; return draw();
         case 'notus': toast('Then she is not on your lists. She pays Moodeng herself.'); return draw();
         case 'confirm': follow('confirm'); state.confirmed = true; toast('Kristine is confirmed.'); return draw();
         case 'borrow':
            follow('borrow');
            state.checking = true;
            draw();
            return later(1500, function () { state.checking = false; state.borrowed = true; state.tab = 'lists'; draw(); });
         case 'copy':
            follow('list');
            if (el) copyText();
            state.copied = true;
            draw();
            return later(way().by === 'auto' ? 0 : 450, function () { state.view = 'system'; draw(); });
         case 'late': follow('late'); state.popup = !state.popup; return draw();
         case 'day':
            state.moved = payday + Number(el ? el.dataset.n : 3) * DAY;
            state.popup = false;
            toast('Moved to ' + longDay(state.moved) + '. Your staff are not late.');
            draw();
            return later(1600, function () { state.view = 'phone'; draw(); });
         case 'send':
            follow('send');
            if (state.sent) return;
            state.sentLimit = state.limit;
            state.sent = true;
            state.landed = state.way === 'usdc';
            toast(state.way === 'usdc' ? 'Payday. Every repayment came out by itself.' : 'Thank you. This page shows when it lands.');
            draw();
            return later(1600, function () {
               state.landed = true;
               state.view = 'phone';
               if (state.way !== 'usdc') toast('It landed. Everyone on the list is paid up.');
               draw();
            });
      }
   }
   // "Show me": does the step's one action, the way a hand would.
   function showMe() {
      var id = step().id;
      if (state.checking) return;
      if (id === 'late' && !state.popup) {
         state.view = 'company';
         act('late');
         return later(800, function () { act('day'); });
      }
      var name = { join: 'join', confirm: 'confirm', borrow: 'borrow', list: 'copy', late: 'day', send: 'send' }[id];
      state.view = step().side;
      act(name);
   }

   root.addEventListener('click', function (event) {
      var el = event.target.closest('[data-act]');
      if (el && root.contains(el)) act(el.dataset.act, el);
   });
   var redrawLink = function () {
      var box = root.querySelector('[data-link]');
      if (box) box.innerHTML = connection();
   };
   root.addEventListener('input', function (event) {
      if (event.target.id === 'co-name') state.company = clean(event.target.value);
      else if (event.target.name === 'way') state.way = event.target.value;
      else return;
      redrawLink();
   });
   root.addEventListener('submit', function (event) {
      event.preventDefault();
      go(1);
   });
   window.history.replaceState({ at: 0 }, '');
   window.addEventListener('popstate', function (event) { go(event.state ? event.state.at : 0, true); });
   draw();
})();
