// Anthropic's own library, in a file of its own: it is loaded only when the backup AI is asked, and the site's tests,
// which also read callFollowups.ts, can't open npm: addresses.
// @ts-ignore The site's type check doesn't know npm: addresses. Deno does.
import Anthropic from 'npm:@anthropic-ai/sdk@1.19.0';

// Two more tries when it is busy; the caller's signal limits the time.
export const claudeClient = (key: string) => new Anthropic({ apiKey: key, maxRetries: 2 });
