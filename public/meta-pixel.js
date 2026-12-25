// Meta pixels: "Moodeng Credit | SEA" (portfolio "G") and "Moodeng.app" (the one U-Bridge's ads use).
// Every fbq('track', ...) goes to both, so src/lib/metaPixel.ts needs no pixel id.
// Loaded by the React app's index.html and the static landing pages.
//
// A pixel notes the address of the page it runs on, and of the page before it. So it is not loaded at all while either
// is somebody's key (/proof/TOKEN, /send/TOKEN, /auth/confirm?code=…) or holds an email or phone number: there the app calls
// moodengPixelStart() on the first page after it, and sign-ups are counted then. In the app each new screen's PageView is
// sent by src/lib/analytics/trackers.ts, not by the pixel, which would follow the address into those pages.
(function (f, b) {
   if (f.fbq) return;
   // The same addresses as holdsKeyOrContact in src/lib/analytics/secretAddress.ts (src/test/metaPixel.test.ts compares them).
   var HOLD = [
      /(\/|%2F)(proof|send|partner|screen-interview|r|guide(\/|%2F)history|fb)(\/|%2F)[^\/?#&%\s"'<>\\]/i,
      /([?&#]|%3F|%26|%23)(token|token_hash|access_token|refresh_token|provider_token|provider_refresh_token|id_token|tgAuthResult|hash|ps|fbcode|email|phone|whatsapp)(=|%3D)(?!%26|%23)[^&#\s"'<>\\]/i,
      /MDNG-[A-Z0-9]{4,12}(?![A-Z0-9])/i,
      /(\/|%2F)company(\/|%2F)?(\?[^#\s"'<>\\]*)?(#|%23)[^&\s"'<>\\]/i,
      /\/(auth\/[a-z\/-]+|reset-password|unsubscribe|sms-test)\?([^\s"'<>\\]*&)?(code|state|t)=[^&#\s"'<>\\]/i
   ];
   var held = function (address) {
      for (var i = 0; i < HOLD.length; i++) if (HOLD[i].test(address || '')) return true;
      return false;
   };

   // Meta's script puts the address on an event when it sends it, and it sends nothing before its settings are in. So an event
   // waits here until then, and goes only from a page it may see: never with the address of a page they moved to meanwhile.
   var PIXELS = ['1126927369695411'];
   var events = [];
   var ready = false;
   var isReady = function () {
      var loaded = n.instance && n.instance.configsLoaded;
      if (!loaded) return false;
      for (var i = 0; i < PIXELS.length; i++) if (!loaded[PIXELS[i]]) return false;
      return true;
   };
   var pass = function (args) {
      n.callMethod ? n.callMethod.apply(n, args) : n.queue.push(args);
   };
   /** Sends what waits, if it may go now. The app also calls it on each new screen (trackers.ts). */
   var flush = (f.moodengPixelFlush = function () {
      if (!ready || held(f.location.href)) return;
      var now = events;
      events = [];
      for (var i = 0; i < now.length; i++) pass(now[i]);
   });
   var n = (f.fbq = function () {
      if (arguments[0] === 'init') return pass(arguments);
      events.push(arguments);
      flush();
   });
   if (!f._fbq) f._fbq = n;
   n.push = n;
   n.loaded = !0;
   n.version = '2.0';
   n.queue = [];
   n.disablePushState = true;
   n.allowDuplicatePageViews = true; // one for each screen, sent by the app

   var started = false;
   /** Loads the pixels and counts this page, once. False = nothing done: already started, or this address must not be seen. */
   f.moodengPixelStart = function () {
      if (started || held(f.location.href) || held(b.referrer)) return false;
      started = true;
      n('init', PIXELS[0]);
      // Team pages, and the password and unsubscribe pages, never start the U-Bridge one.
      if (!/^\/(admin|follow-up|reset-password|unsubscribe)(\/|$)/i.test(f.location.pathname)) {
         PIXELS.push('1757884122709419');
         n('init', '1757884122709419');
      }
      n('track', 'PageView');
      var t = b.createElement('script');
      t.async = !0;
      t.src = 'https://connect.facebook.net/en_US/fbevents.js';
      var s = b.getElementsByTagName('script')[0];
      s.parentNode.insertBefore(t, s);
      // Meta's script is there but keeps no list of settings any more (Meta changed it): after 15 seconds events go as they
      // always did. Without the script, or with the list there and ours not on it, they keep waiting: Meta would only hold them
      // itself, and send them later from whatever page is open then.
      var asked = 0;
      var look = function () {
         asked++;
         ready = isReady() || (asked >= 75 && !!n.callMethod && !(n.instance && n.instance.configsLoaded));
         if (ready) flush();
         else setTimeout(look, asked < 75 ? 200 : 2000);
      };
      setTimeout(look, 200);
      return true;
   };
   f.moodengPixelStart();
})(window, document);
