// Meta pixels: "Moodeng Credit | SEA" (portfolio "G") and "Moodeng.app" (the one U-Bridge's ads use).
// Every fbq('track', ...) goes to both, so src/lib/metaPixel.ts needs no pixel id.
// Loaded by the React app's index.html and the static landing pages. The pixels follow the app's
// client-side route changes on their own, so each screen counts as a PageView.
!(function (f, b, e, v, n, t, s) {
   if (f.fbq) return;
   n = f.fbq = function () {
      n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
   };
   if (!f._fbq) f._fbq = n;
   n.push = n;
   n.loaded = !0;
   n.version = '2.0';
   n.queue = [];
   t = b.createElement(e);
   t.async = !0;
   t.src = v;
   s = b.getElementsByTagName(e)[0];
   s.parentNode.insertBefore(t, s);
})(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '1126927369695411');
// A pixel shows its owner the address of each page. Pages whose address is a private key (proof, send,
// partner and interview links, password reset) and team pages never start the U-Bridge one.
if (
   !/^\/(proof|send|partner|screen-interview|guide\/history|admin|follow-up|reset-password|unsubscribe)(\/|$)/i.test(
      window.location.pathname
   )
) {
   fbq('init', '1757884122709419');
}
fbq('track', 'PageView');
