// Facebook ads: what we ask Meta for, and how its answer becomes the rows we save (public.ad_days). Read only: nothing
// here can change an ad. Pure except readMeta, which is handed its own fetch.
//
// Meta refuses an address without a version ("deprecated version", code 2635), so the version is always in it.

export const META_VERSION = 'v27.0';
/** Meta goes on adding sign-ups to a day for a week after the click, so the last days are read again every time. */
export const READ_AGAIN_DAYS = 10;

export type AdKind = 'total' | 'ad' | 'age' | 'gender' | 'place' | 'phone' | 'where_shown';
export interface AdNumbers {
   spend: number;
   shown: number;
   clicks: number;
   opened: number;
   signups: number;
   chats: number;
}
/** What a list cannot tell is null, never 0. */
type Told = Pick<AdNumbers, 'spend' | 'shown' | 'clicks'> & Record<'opened' | 'signups' | 'chats', number | null>;
export interface AdRow extends Told {
   day: string;
   kind: AdKind;
   key: string;
   label: string;
}
export interface AdItem {
   id: string;
   name: string;
   campaign_id: string;
   campaign: string;
}

type Raw = Record<string, unknown>;
const FIELDS = 'spend,impressions,actions';

/** One question per list: Meta does not allow these splits in one answer (only age and gender go together). */
export const ASKS: ReadonlyArray<{ kinds: AdKind[]; query: string }> = [
   { kinds: ['total'], query: `fields=${FIELDS}` },
   { kinds: ['ad'], query: `level=ad&fields=${FIELDS},ad_id,ad_name,campaign_id,campaign_name` },
   { kinds: ['age', 'gender'], query: `fields=${FIELDS}&breakdowns=age,gender` },
   { kinds: ['place'], query: `fields=${FIELDS}&breakdowns=region` },
   { kinds: ['phone'], query: `fields=${FIELDS}&breakdowns=impression_device` },
   { kinds: ['where_shown'], query: `fields=${FIELDS}&breakdowns=publisher_platform,platform_position` }
];

const num = (value: unknown): number => {
   const n = Number(value ?? 0);
   return Number.isFinite(n) ? n : 0;
};
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Meta's own names for what we count. One name each: "omni_…" and "offsite_…" are the same people counted again. */
export function numbersOf(raw: Raw): AdNumbers {
   const actions = Array.isArray(raw.actions) ? (raw.actions as Raw[]) : [];
   const action = (type: string) => num(actions.find((a) => a?.action_type === type)?.value);
   return {
      spend: num(raw.spend),
      shown: num(raw.impressions),
      clicks: action('link_click'),
      opened: action('landing_page_view'),
      signups: action('complete_registration'),
      chats: action('onsite_conversion.messaging_conversation_started_7d')
   };
}

const PLATFORMS: Record<string, string> = {
   facebook: 'Facebook',
   instagram: 'Instagram',
   messenger: 'Messenger',
   audience_network: 'Other apps',
   threads: 'Threads',
   whatsapp: 'WhatsApp'
};
const plainWords = (value: string) => value.replace(/_/g, ' ').trim();

/** "Facebook, reels". Meta repeats the app's name in some places ("facebook_reels", "instagram_stories"). */
export function whereShown(platform: string, position: string): string {
   const app = PLATFORMS[platform] ?? (plainWords(platform) || 'Not known');
   const spot = plainWords(position.replace(new RegExp(`^${platform}_`), ''));
   return spot && spot !== 'unknown' ? `${app}, ${spot}` : app;
}

export function phoneOf(device: string): { key: string; label: string } {
   if (/^(iphone|ipad|ipod)$/.test(device)) return { key: 'ios', label: 'iPhone' };
   if (/^android/.test(device)) return { key: 'android', label: 'Android' };
   if (device === 'desktop') return { key: 'desktop', label: 'Computer' };
   return { key: 'unknown', label: 'Not known' };
}

/** "Davao Region" and "Davao" are one place. The keys are the ones app_private.ph_region gives our own people. */
export function placeOf(region: string): { key: string; label: string } {
   if (/muslim mindanao|bangsamoro/i.test(region)) return { key: 'bangsamoro', label: 'Bangsamoro' };
   const label = region.replace(/\s+(administrative region|region)$/i, '').trim();
   return { key: label.toLowerCase(), label };
}

/** The group a raw row belongs to, for one kind of list. */
function groupOf(kind: AdKind, raw: Raw): { key: string; label: string } {
   if (kind === 'total') return { key: 'all', label: 'All ads' };
   if (kind === 'ad') return { key: text(raw.ad_id), label: text(raw.ad_name) || 'No name' };
   if (kind === 'age') {
      const age = text(raw.age);
      return /^\d/.test(age)
         ? { key: age, label: age.replace('-', ' to ').replace('65+', '65 and over') }
         : { key: 'unknown', label: 'Not known' };
   }
   if (kind === 'gender') {
      const gender = text(raw.gender);
      return gender === 'female'
         ? { key: 'female', label: 'Women' }
         : gender === 'male'
           ? { key: 'male', label: 'Men' }
           : { key: 'unknown', label: 'Not known' };
   }
   if (kind === 'place') {
      const region = text(raw.region);
      return region && region.toLowerCase() !== 'unknown' ? placeOf(region) : { key: 'unknown', label: 'Not known' };
   }
   if (kind === 'phone') return phoneOf(text(raw.impression_device));
   const platform = text(raw.publisher_platform);
   const label = whereShown(platform, text(raw.platform_position));
   return { key: label.toLowerCase(), label };
}

/** Meta's rows for one question, as the rows we save: one per day and group, added up where groups fold together. */
export function rowsOf(kinds: readonly AdKind[], raws: readonly Raw[]): AdRow[] {
   const out = new Map<string, AdRow>();
   for (const raw of raws) {
      const day = text(raw.date_start);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Meta sent a row without a day');
      const n = numbersOf(raw);
      for (const kind of kinds) {
         const { key, label } = groupOf(kind, raw);
         if (!key) throw new Error(`Meta sent a row without its ${kind}`);
         const id = `${day}|${kind}|${key}`;
         // Meta leaves these three out of the list of places.
         const none = kind === 'place' ? null : 0;
         const row = out.get(id) ?? { day, kind, key, label, spend: 0, shown: 0, clicks: 0, opened: none, signups: none, chats: none };
         for (const field of Object.keys(n) as Array<keyof AdNumbers>) {
            const sofar = row[field];
            if (sofar !== null) row[field] = sofar + n[field];
         }
         // Satang added up in floats: 0.1 + 0.2.
         row.spend = Math.round(row.spend * 100) / 100;
         out.set(id, row);
      }
   }
   return [...out.values()];
}

/** The ads that had any row, with their campaign: our ad tag is the campaign's number. */
export function itemsOf(raws: readonly Raw[]): AdItem[] {
   const out = new Map<string, AdItem>();
   for (const raw of raws) {
      const id = text(raw.ad_id);
      if (id)
         out.set(id, { id, name: text(raw.ad_name) || 'No name', campaign_id: text(raw.campaign_id), campaign: text(raw.campaign_name) });
   }
   return [...out.values()];
}

/** Baht a day the running ads may spend. A budget sits on the campaign or on its ad sets, never on both. In satang. */
export function dailyBudgetOf(campaigns: readonly Raw[], adsets: readonly Raw[]): number {
   const running = (list: readonly Raw[]) => list.filter((item) => item.effective_status === 'ACTIVE');
   const live = running(campaigns);
   let satang = 0;
   for (const campaign of live) {
      const own = num(campaign.daily_budget);
      satang +=
         own ||
         running(adsets)
            .filter((set) => set.campaign_id === campaign.id)
            .reduce((sum, set) => sum + num(set.daily_budget), 0);
   }
   return satang / 100;
}

/** What one creative needs to be shown as people see it. Meta keeps the text in another corner for every way an ad was made. */
export const POSTER_FIELDS =
   'id,creative{id,title,body,image_url,image_hash,thumbnail_url,call_to_action_type,object_story_spec,asset_feed_spec}';

export interface AdPoster {
   id: string;
   headline: string | null;
   words: string | null;
   button: string | null;
   /** Our name for the picture in the account ("hash"): its address is asked for with it. */
   hash: string | null;
   /** An address Meta gave right away. It stops working after a while, so the picture is copied. */
   url: string | null;
}

const obj = (value: unknown): Raw => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {});
const first = (value: unknown): Raw => (Array.isArray(value) ? obj(value[0]) : {});
const someText = (...values: unknown[]): string | null => values.map(text).find((value) => value !== '') ?? null;

/** The poster and the text of one ad, from whichever corner holds them. */
export function posterOf(ad: Raw): AdPoster {
   const creative = obj(ad.creative);
   const story = obj(creative.object_story_spec);
   const feed = obj(creative.asset_feed_spec);
   const link = obj(story.link_data);
   const video = obj(story.video_data);
   const photo = obj(story.photo_data);
   const slide = first(link.child_attachments);
   const button = someText(
      creative.call_to_action_type,
      obj(link.call_to_action).type,
      obj(video.call_to_action).type,
      Array.isArray(feed.call_to_action_types) ? feed.call_to_action_types[0] : null
   );
   return {
      id: text(ad.id),
      headline: someText(first(feed.titles).text, link.name, video.title, creative.title, slide.name),
      words: someText(first(feed.bodies).text, link.message, video.message, photo.caption, creative.body),
      // "APPLY_NOW" → "Apply now"
      button: button && button !== 'NO_BUTTON' ? button.charAt(0) + plainWords(button).slice(1).toLowerCase() : null,
      hash: someText(first(feed.images).hash, link.image_hash, video.image_hash, creative.image_hash, slide.image_hash),
      url: someText(creative.image_url, link.picture, video.image_url, photo.url, slide.picture, creative.thumbnail_url)
   };
}

/** Pictures are only fetched from Meta's own picture servers. */
export function isMetaPicture(address: string): boolean {
   try {
      const url = new URL(address);
      return url.protocol === 'https:' && /\.(fbcdn\.net|facebook\.com)$/.test(url.hostname);
   } catch {
      return false;
   }
}

/** Where the copy of a picture is kept. The same picture keeps the same place, so it is copied once. */
export function posterPath(poster: AdPoster): string | null {
   const picture = poster.hash ?? (poster.url ? (new URL(poster.url).pathname.split('/').pop() ?? '') : '');
   const name = picture
      .replace(/\.[a-z]+$/i, '')
      .replace(/[^A-Za-z0-9_-]/g, '')
      .slice(0, 80);
   return /^\d+$/.test(poster.id) && name ? `${poster.id}/${name}` : null;
}

/** How many different people saw the ads, and how often each. Null when nobody did or Meta left it out. */
export function reachOf(rows: readonly Raw[]): { people: number; times: number } | null {
   const people = num(rows[0]?.reach);
   return people > 0 ? { people, times: Math.round((num(rows[0]?.impressions) / people) * 100) / 100 } : null;
}

/** Why Meta said no, in words for the page. Never its own message: that can hold the key. */
export function refusalWords(status: number, code: number | null): string {
   if (code === 190 || status === 401) return 'The Facebook key stopped working. Make a new one.';
   if (code === 10 || code === 200 || (code !== null && code >= 200 && code < 300))
      return 'The Facebook key may not read these ads any more.';
   if (code === 4 || code === 17 || code === 32 || code === 613 || (code !== null && code >= 80000 && code <= 80014)) {
      return 'Facebook says we asked too often. It works again by itself.';
   }
   if (status === 0 || status >= 500) return 'Facebook did not answer.';
   return `Facebook refused the question (code ${code ?? status}).`;
}

/** Meta's refusal. Its message is always one of refusalWords, so it can be shown and logged. */
export class MetaRefused extends Error {}

/** All rows of one GET, page after page. The next page is asked for by its cursor: Meta's own "next" link holds the key. */
export async function readMeta(path: string, token: string, get: typeof fetch = fetch, limit = 500): Promise<Raw[]> {
   const rows: Raw[] = [];
   let after = '';
   for (let page = 0; page < 30; page += 1) {
      const address = `https://graph.facebook.com/${META_VERSION}/${path}${path.includes('?') ? '&' : '?'}limit=${limit}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
      let status = 0;
      let body: Raw | null = null;
      try {
         const res = await get(address, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
         status = res.status;
         body = (await res.json().catch(() => null)) as Raw | null;
      } catch {
         throw new MetaRefused(refusalWords(0, null));
      }
      const refused = body?.error as Raw | undefined;
      if (status !== 200 || refused || !Array.isArray(body?.data)) {
         const code = refused && Number.isFinite(Number(refused.code)) ? Number(refused.code) : null;
         throw new MetaRefused(refusalWords(status === 200 ? 500 : status, code));
      }
      rows.push(...(body!.data as Raw[]));
      const paging = body!.paging as { next?: string; cursors?: { after?: string } } | undefined;
      after = paging?.next ? (paging.cursors?.after ?? '') : '';
      if (!after) return rows;
   }
   throw new MetaRefused('Facebook sent more pages than expected.');
}

/** Baht for one dollar, or null when the answer makes no sense. */
export const saneThb = (value: unknown): number | null => {
   const n = Number(value);
   return Number.isFinite(n) && n >= 20 && n <= 60 ? n : null;
};
