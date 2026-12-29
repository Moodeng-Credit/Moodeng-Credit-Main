// The push services browsers really use. The endpoint comes from the user's device, so anything else is refused:
// otherwise our server would post to any address a user picks.
const PUSH_HOST = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))$/;

/** null when we may post there, else a short reason naming the host only (never the full endpoint: it is a device key). */
export const refusedPushEndpoint = (endpoint: unknown): string | null => {
   let url: URL;
   try {
      url = new URL(String(endpoint));
   } catch {
      return 'not a URL';
   }
   if (url.protocol !== 'https:') return `not https (${url.hostname.slice(0, 100)})`;
   return PUSH_HOST.test(url.hostname) ? null : `unknown push host (${url.hostname.slice(0, 100)})`;
};
