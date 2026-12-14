// EVIDENCE business branch (switch evidence_business; evidence spec 2026-12-07, phase 3 "Business branch"). THE ONE
// TABLE of what a borrower who sells, freelances or has side income is asked, per kind of business: the photo cards
// (title, button, the "good one" hint line, an optional small link, and what the photo reader looks for) and the
// questions after the photos (tap list / number / peso). Emma edits the words here; no logic needs to change.
//   - Titles: **…** is drawn bold. One card = one exact action; the button repeats it.
//   - `look` and `numbers` go to the photo reader only (supabase/functions/_shared/bizRead.ts), never to the borrower.
//   - Changing an ask's id, kind or options, or adding an ask, also needs the database's list
//     (public.evidence_business_save, migration 20261207160000); src/test/evidenceBusiness.test.ts says so if they differ.
// Every Filipino line is marked "FIL: native check" (a native speaker reads them before launch).
//
// Pure: no imports, no I/O, no clock. The server keeps a copy (supabase/functions/_shared/intakeBusiness.ts) that must
// stay byte-for-byte identical; src/test/intakeSync.test.ts checks it.

export type BizText = { en: string; fil: string };
const t = (en: string, fil: string): BizText => ({ en, fil });
type BizOpt = { id: string; label: BizText };
const o = (id: string, en: string, fil: string): BizOpt => ({ id, label: { en, fil } });

export type BizType = 'food' | 'sari' | 'stall' | 'online' | 'rides' | 'services' | 'farm' | 'other';
/** Q-BIZ: "What kind of business?" (eight taps, spec wording). */
export const BIZ_TYPES: readonly BizOpt[] = [
   o('food', 'Food', 'Pagkain'), // FIL: native check
   o('sari', 'Sari-sari store', 'Sari-sari store'), // FIL: native check
   o('stall', 'Market or street stall', 'Puwesto sa palengke o kalye'), // FIL: native check
   o('online', 'Online selling', 'Online selling'), // FIL: native check
   o('rides', 'Rides or delivery', 'Rides o delivery'), // FIL: native check
   o('services', 'Services', 'Serbisyo'), // FIL: native check
   o('farm', 'Farming or fishing', 'Pagsasaka o pangingisda'), // FIL: native check
   o('other', 'Something else', 'Iba pa') // FIL: native check
];
export const BIZ_TYPE_IDS = BIZ_TYPES.map((x) => x.id) as readonly BizType[];

/** Numbers the photo reader may return; each photo lists the ones that make sense for it (the rest stay null). */
export type BizNumber = 'prices' | 'orders_total' | 'earnings_total' | 'receipt_date' | 'receipt_total' | 'plate_seen';
export const BIZ_NUMBERS: readonly BizNumber[] = [
   'prices',
   'orders_total',
   'earnings_total',
   'receipt_date',
   'receipt_total',
   'plate_seen'
];

export type BizPhoto = {
   /** Stable id (kept on the evidence row). */
   id: string;
   title: BizText;
   /** 'photo' = "Take photo", 'screenshot' = "Send screenshot", 'video' = "Record" (a short video, no AI read: a person looks). */
   how: 'photo' | 'screenshot' | 'video';
   /** The small "good one" line above the button. */
   hint: BizText;
   /** Optional small link instead of the photo ("I don't keep one"). Without one the card offers "I can't". */
   skip?: BizText;
   /** For the photo reader only (English): what the picture should show. */
   look: string;
   numbers: readonly BizNumber[];
};
export type BizAsk = {
   /** Stable id: the evidence row is business:ask:<id>. */
   id: string;
   kind: 'tap' | 'number' | 'peso';
   title: BizText;
   options?: readonly BizOpt[];
   /** A small "Something else" link that opens one short line (tap questions only). */
   other?: boolean;
   /**
    * The title with a figure the photo reader found ("₱{orders} in orders this month…"), from the first of these photos
    * that has it; without one, `title` is asked (no figure). The server copies the figure itself.
    */
   figure?: { photos: readonly string[]; number: BizNumber; title: BizText };
};
export type BizRow = { photos: readonly BizPhoto[]; asks: readonly BizAsk[] };

const TAKE = (what: string, fil: string) => t(`Take a photo of ${what}`, fil);
const RECEIPT_HINT = t('The newest one. Date and total readable.', 'Ang pinakabago. Kita ang petsa at total.'); // FIL: native check
const PRICES_HINT = t('Every price readable.', 'Kita lahat ng presyo.'); // FIL: native check

/** The table: per kind of business, up to 4 photo cards (one at a time), then the questions. */
export const BIZ_TABLE: Record<BizType, BizRow> = {
   food: {
      photos: [
         {
            id: 'menu',
            title: TAKE('your **menu with prices**', 'Kunan ng picture ang **menu na may presyo** mo'), // FIL: native check
            how: 'photo',
            hint: PRICES_HINT,
            look: 'a menu, menu board or price list of food, with prices',
            numbers: ['prices']
         },
         {
            id: 'kitchen',
            title: TAKE('your **cooking area**', 'Kunan ng picture ang **lutuan** mo'), // FIL: native check
            how: 'photo',
            hint: t('The stove and pots in view.', 'Kita ang kalan at mga kaldero.'), // FIL: native check
            look: 'a cooking area: a stove, pots, a small kitchen or a food cart',
            numbers: []
         },
         {
            id: 'food',
            title: TAKE('**today’s food** on display', 'Kunan ng picture ang **pagkain ngayong araw** na naka-display'), // FIL: native check
            how: 'photo',
            hint: t('As your customers see it.', 'Gaya ng nakikita ng customer mo.'), // FIL: native check
            look: 'cooked food on display for sale',
            numbers: []
         },
         {
            id: 'receipt',
            title: TAKE('a **market or supplier receipt**', 'Kunan ng picture ang isang **resibo mula sa palengke o supplier**'), // FIL: native check
            how: 'photo',
            hint: RECEIPT_HINT,
            look: 'a receipt from a market stall or a food supplier',
            numbers: ['receipt_date', 'receipt_total']
         }
      ],
      asks: [
         {
            id: 'plates',
            kind: 'number',
            title: t('About how many **plates** on a normal day?', 'Mga ilang **plato** sa isang karaniwang araw?') // FIL: native check
         },
         {
            id: 'buy',
            kind: 'tap',
            title: t('How often do you **buy ingredients**?', 'Gaano kadalas ka **bumibili ng sangkap**?'), // FIL: native check
            options: [
               o('daily', 'Daily', 'Araw-araw'), // FIL: native check
               o('few_days', 'Every few days', 'Kada ilang araw'), // FIL: native check
               o('weekly', 'Weekly', 'Linggo-linggo') // FIL: native check
            ]
         }
      ]
   },
   sari: {
      photos: [
         {
            id: 'shelves',
            title: TAKE('your **shelves** from the front', 'Kunan ng picture ang **estante** mo mula sa harap'), // FIL: native check
            how: 'photo',
            hint: t('Step back so every shelf fits.', 'Umatras nang kaunti para kita lahat ng estante.'), // FIL: native check
            look: 'the shelves of a small neighbourhood store (sari-sari store) seen from the front, with goods on them',
            numbers: []
         },
         {
            id: 'receipt',
            title: TAKE('a **supplier receipt**', 'Kunan ng picture ang isang **resibo mula sa supplier**'), // FIL: native check
            how: 'photo',
            hint: RECEIPT_HINT,
            look: 'a receipt from a supplier or wholesaler for store goods',
            numbers: ['receipt_date', 'receipt_total']
         },
         {
            id: 'utang',
            title: TAKE('your **utang list**', 'Kunan ng picture ang **listahan ng utang** mo'), // FIL: native check
            how: 'photo',
            hint: t('This month’s page.', 'Ang page ngayong buwan.'), // FIL: native check
            skip: t('I don’t keep one', 'Wala akong listahan'), // FIL: native check
            look: 'a handwritten list of customers who owe the store money (an utang list), in a notebook or on paper',
            numbers: []
         }
      ],
      asks: [
         {
            id: 'restock',
            kind: 'tap',
            title: t('How often do you **restock**?', 'Gaano kadalas ka **namimili ng paninda**?'), // FIL: native check
            options: [
               o('weekly', 'Weekly', 'Linggo-linggo'), // FIL: native check
               o('two_weeks', 'Every 2 weeks', 'Kada 2 linggo'), // FIL: native check
               o('monthly', 'Monthly', 'Buwan-buwan') // FIL: native check
            ]
         },
         {
            id: 'owed',
            kind: 'peso',
            title: t('How much do customers **owe you**?', 'Magkano ang **utang sa iyo** ng mga customer?') // FIL: native check
         }
      ]
   },
   stall: {
      photos: [
         {
            id: 'stall',
            title: TAKE('your **stall with your goods**', 'Kunan ng picture ang **puwesto mo kasama ang paninda**'), // FIL: native check
            how: 'photo',
            hint: t('Your stall and goods in one photo.', 'Kita ang puwesto at paninda sa isang picture.'), // FIL: native check
            look: 'a market or street stall with goods for sale',
            numbers: []
         },
         {
            id: 'ticket',
            title: TAKE('your **stall ticket or rent receipt**', 'Kunan ng picture ang **ticket o resibo ng upa sa puwesto** mo'), // FIL: native check
            how: 'photo',
            hint: RECEIPT_HINT,
            look: 'a market stall ticket or a receipt for stall rent',
            numbers: ['receipt_date', 'receipt_total']
         }
      ],
      asks: [
         {
            id: 'days',
            kind: 'tap',
            title: t('Which **days** are you there?', 'Anong **mga araw** ka nandoon?'), // FIL: native check
            options: [
               o('every_day', 'Every day', 'Araw-araw'), // FIL: native check
               o('most_days', 'Most days', 'Halos araw-araw'), // FIL: native check
               o('weekends', 'Weekends', 'Tuwing weekend') // FIL: native check
            ]
         },
         {
            id: 'fee',
            kind: 'peso',
            title: t('How much is the **stall fee** a day?', 'Magkano ang **bayad sa puwesto** kada araw?') // FIL: native check
         }
      ]
   },
   online: {
      photos: [
         {
            id: 'dashboard',
            title: t('Screenshot your **seller dashboard**', 'I-screenshot ang **seller dashboard** mo'), // FIL: native check
            how: 'screenshot',
            hint: t('This month’s sales showing.', 'Kita ang benta ngayong buwan.'), // FIL: native check
            look: 'the seller dashboard of an online shop (Shopee, Lazada, TikTok Shop, Facebook Marketplace) showing sales or orders',
            numbers: ['orders_total']
         },
         {
            id: 'orders',
            title: t('Screenshot your **orders list**', 'I-screenshot ang **listahan ng order** mo'), // FIL: native check
            how: 'screenshot',
            hint: t('This month’s orders.', 'Ang mga order ngayong buwan.'), // FIL: native check
            look: 'a list of orders in an online shop app or page',
            numbers: ['orders_total']
         },
         {
            id: 'stock',
            title: TAKE('your **stock**', 'Kunan ng picture ang **stock** mo'), // FIL: native check
            how: 'photo',
            hint: t('All your stock in one photo.', 'Lahat ng stock mo sa isang picture.'), // FIL: native check
            look: 'goods kept as stock for selling (boxes or items on shelves, a table or the floor)',
            numbers: []
         }
      ],
      asks: [
         {
            id: 'keep',
            kind: 'peso',
            title: t('How much do you **keep** after cost in a month?', 'Magkano ang **natitira sa iyo** pagkatapos ng gastos kada buwan?'), // FIL: native check
            figure: {
               photos: ['dashboard', 'orders'],
               number: 'orders_total',
               // {orders} = the figure the reader found, e.g. ₱18,500.
               title: t(
                  '**{orders}** in orders this month. How much do you **keep** after cost?',
                  '**{orders}** ang order ngayong buwan. Magkano ang **natitira sa iyo** pagkatapos ng gastos?' // FIL: native check
               )
            }
         }
      ]
   },
   rides: {
      photos: [
         {
            id: 'earnings',
            title: t('Screenshot your **earnings screen**', 'I-screenshot ang **earnings screen** mo'), // FIL: native check
            how: 'screenshot',
            hint: t('This week’s or this month’s earnings.', 'Ang kita ngayong linggo o buwan.'), // FIL: native check
            look: 'the earnings screen of a ride or delivery app (Grab, Lalamove, Angkas, Foodpanda, Move It, Joyride, Maxim)',
            numbers: ['earnings_total']
         },
         {
            id: 'vehicle',
            title: TAKE('your **vehicle and plate**', 'Kunan ng picture ang **sasakyan at plaka** mo'), // FIL: native check
            how: 'photo',
            hint: t('The plate readable.', 'Kita ang plaka.'), // FIL: native check
            look: 'a motorbike, tricycle, car, van or bicycle used for rides or delivery, with its plate',
            numbers: ['plate_seen']
         },
         {
            id: 'licence',
            title: TAKE('your **licence**', 'Kunan ng picture ang **lisensya** mo'), // FIL: native check
            how: 'photo',
            hint: t('The front, not blurry.', 'Ang harap, hindi malabo.'), // FIL: native check
            look: 'a driver’s licence card (only say whether it is one; never copy its numbers)',
            numbers: []
         }
      ],
      asks: [
         {
            id: 'own',
            kind: 'tap',
            title: t('Do you **own** the vehicle?', '**Sa iyo** ba ang sasakyan?'), // FIL: native check
            options: [
               o('own', 'I own it', 'Akin ito'), // FIL: native check
               o('boundary', 'I pay boundary', 'Nagbo-boundary ako'), // FIL: native check
               o('rent', 'I rent', 'Inuupahan ko') // FIL: native check
            ]
         },
         {
            id: 'fuel',
            kind: 'peso',
            title: t('How much is **fuel** a day?', 'Magkano ang **gasolina** kada araw?') // FIL: native check
         }
      ]
   },
   services: {
      photos: [
         {
            id: 'workarea',
            title: TAKE('your **work area**', 'Kunan ng picture ang **lugar ng trabaho** mo'), // FIL: native check
            how: 'photo',
            hint: t('Wide, so we see the whole place.', 'Malawak, para kita ang buong lugar.'), // FIL: native check
            look: 'the place where they do their service work (a small shop, a corner, a workspace)',
            numbers: []
         },
         {
            id: 'tools',
            title: TAKE('your **tools**', 'Kunan ng picture ang **mga gamit** mo'), // FIL: native check
            how: 'photo',
            hint: t('The tools you use most.', 'Ang mga gamit na madalas mong gamitin.'), // FIL: native check
            look: 'tools or equipment for a service trade',
            numbers: []
         },
         {
            id: 'prices',
            title: TAKE('your **price list**', 'Kunan ng picture ang **listahan ng presyo** mo'), // FIL: native check
            how: 'photo',
            hint: PRICES_HINT,
            look: 'a price list for services',
            numbers: ['prices']
         },
         {
            id: 'messages',
            title: t('Screenshot **two customer messages**', 'I-screenshot ang **dalawang message ng customer**'), // FIL: native check
            how: 'screenshot',
            hint: t('Chats about a job or an order.', 'Mga chat tungkol sa trabaho o order.'), // FIL: native check
            look: 'a screenshot of chat messages with customers about a job, a booking or an order',
            numbers: []
         }
      ],
      asks: [
         {
            id: 'customers',
            kind: 'number',
            title: t('How many **customers** in a normal week?', 'Ilang **customer** sa isang karaniwang linggo?') // FIL: native check
         }
      ]
   },
   farm: {
      photos: [
         {
            id: 'land',
            title: TAKE('your **land, boat or animals**', 'Kunan ng picture ang **lupa, bangka o hayop** mo'), // FIL: native check
            how: 'photo',
            hint: t('Wide, so we see it all.', 'Malawak, para kita lahat.'), // FIL: native check
            look: 'farm land or crops, a fishing boat, or farm animals',
            numbers: []
         },
         {
            id: 'buyer_receipt',
            title: TAKE('a **buyer’s receipt or weighing slip**', 'Kunan ng picture ang **resibo ng buyer o timbangan**'), // FIL: native check
            how: 'photo',
            hint: RECEIPT_HINT,
            look: 'a receipt from a buyer, or a weighing slip, for crops, fish or animals sold',
            numbers: ['receipt_date', 'receipt_total']
         }
      ],
      asks: [
         {
            id: 'harvest',
            kind: 'tap',
            title: t('When is your next **harvest or sale**?', 'Kailan ang susunod mong **ani o benta**?'), // FIL: native check
            options: [
               o('this_month', 'This month', 'Ngayong buwan'), // FIL: native check
               o('next_month', 'Next month', 'Sa susunod na buwan'), // FIL: native check
               o('later', 'Later', 'Mas matagal pa') // FIL: native check
            ]
         },
         {
            id: 'between',
            kind: 'tap',
            title: t('What do you **live on** in between?', 'Saan ka **kumukuha ng panggastos** habang naghihintay?'), // FIL: native check
            options: [
               o('job', 'Another job', 'Ibang trabaho'), // FIL: native check
               o('family', 'Family helps', 'Tulong ng pamilya'), // FIL: native check
               o('savings', 'Savings', 'Ipon'), // FIL: native check
               o('small_sales', 'Small sales', 'Maliit na benta') // FIL: native check
            ],
            other: true
         }
      ]
   },
   other: {
      photos: [
         {
            id: 'video',
            title: t('**Record 20 seconds** showing your work.', '**Mag-record ng 20 segundo** na ipinapakita ang trabaho mo.'), // FIL: native check
            how: 'video',
            hint: t('Your place and what you do.', 'Ang lugar mo at ang ginagawa mo.'), // FIL: native check
            look: '',
            numbers: []
         }
      ],
      asks: []
   }
};

/** For every kind of business: the permit question, and its photo when they have one ("None" is fine). */
export const PERMIT_OPTIONS: readonly BizOpt[] = [
   o('barangay', 'Barangay', 'Barangay'), // FIL: native check
   o('dti', 'DTI', 'DTI'), // FIL: native check
   o('mayor', 'Mayor’s', 'Mayor’s'), // FIL: native check
   o('none', 'None', 'Wala') // FIL: native check
];
export const PERMIT_TITLE = t('Do you have a **permit**?', 'May **permit** ka ba?'); // FIL: native check
export const PERMIT_PHOTO: BizPhoto = {
   id: 'permit',
   title: t('Take a photo of it.', 'Kunan ito ng picture.'), // FIL: native check
   how: 'photo',
   hint: t('The whole paper, readable.', 'Buong papel, malinaw.'), // FIL: native check
   look: 'a business permit: a Barangay business clearance, a DTI business name registration, or a Mayor’s permit',
   numbers: []
};
/** Pay lands in cash: their own record of sales. Always marked for a person (never decides anything). */
export const CASH_PHOTO: BizPhoto = {
   id: 'notebook',
   title: TAKE('your **sales notebook or receipts**', 'Kunan ng picture ang **notebook ng benta o mga resibo** mo'), // FIL: native check
   how: 'photo',
   hint: t('This month’s page.', 'Ang page ngayong buwan.'), // FIL: native check
   look: 'a notebook or paper where sales are written down, or sales receipts',
   numbers: ['receipt_date', 'receipt_total']
};
export const Q_BIZ_TITLE = t('What kind of **business**?', 'Anong klase ng **negosyo**?'); // FIL: native check

// ── The slots the cards use ──────────────────────────────────────────────────────────────────────────────
/** Photo cards: biz0..biz3 (the table's photos in order), bizp (permit), bizc (cash notebook). */
export type BizSlotCard = 'biz0' | 'biz1' | 'biz2' | 'biz3' | 'bizp' | 'bizc';
export const BIZ_PHOTO_CARDS: readonly BizSlotCard[] = ['biz0', 'biz1', 'biz2', 'biz3', 'bizp', 'bizc'];
export const isBizPhotoCard = (c: unknown): c is BizSlotCard => typeof c === 'string' && (BIZ_PHOTO_CARDS as readonly string[]).includes(c);
/** The evidence row slot of a photo card: 0..3, permit, cash (business:photo:<slot>). */
export const BIZ_SLOT: Record<BizSlotCard, string> = { biz0: '0', biz1: '1', biz2: '2', biz3: '3', bizp: 'permit', bizc: 'cash' };
export const MAX_BIZ_PHOTOS = 4;
export const MAX_BIZ_ASKS = 2;
/** The "Something else" video: the types and size the pre-screenings bucket takes (20 MB, migration 20261116180000). */
export const BIZ_VIDEO_TYPES: readonly string[] = ['video/mp4', 'video/webm', 'video/quicktime'];
export const BIZ_MAX_VIDEO_BYTES = 20 * 1024 * 1024;
const isBizType = (v: unknown): v is BizType => typeof v === 'string' && (BIZ_TYPE_IDS as readonly string[]).includes(v);
/** The photo a card asks for, for this kind of business; null when the card has none. Pure. */
export const bizPhotoFor = (card: string, type: unknown): BizPhoto | null => {
   if (card === 'bizp') return PERMIT_PHOTO;
   if (card === 'bizc') return CASH_PHOTO;
   const m = /^biz([0-3])$/.exec(card);
   if (!m || !isBizType(type)) return null;
   return BIZ_TABLE[type].photos[Number(m[1])] ?? null;
};
/** The question a card asks (bizq0, bizq1) for this kind of business; null when none. Pure. */
export const bizAskFor = (card: string, type: unknown): BizAsk | null => {
   const m = /^bizq([0-1])$/.exec(card);
   if (!m || !isBizType(type)) return null;
   return BIZ_TABLE[type].asks[Number(m[1])] ?? null;
};
/** The most a number answer takes (plates, customers). */
export const BIZ_MAX_NUMBER = 100_000;
export const BIZ_MAX_PESO = 9_999_999;
export const BIZ_TEXT_MAX = 80;
export const BIZ_OTHER: BizOpt = o('other', 'Something else', 'Iba pa'); // FIL: native check
/** Is this a complete answer to a business question (the same rules as public.evidence_business_save)? Pure. */
export const bizAnswerOk = (ask: BizAsk, v: { v?: unknown; n?: unknown; text?: unknown } | null | undefined): boolean => {
   if (!v || typeof v !== 'object') return false;
   if (ask.kind === 'tap') {
      if (v.v === BIZ_OTHER.id && ask.other) {
         const text = typeof v.text === 'string' ? v.text.trim() : '';
         return text.length > 0 && text.length <= BIZ_TEXT_MAX;
      }
      return typeof v.v === 'string' && (ask.options ?? []).some((x) => x.id === v.v) && v.text === undefined;
   }
   const max = ask.kind === 'number' ? BIZ_MAX_NUMBER : BIZ_MAX_PESO;
   return typeof v.n === 'number' && Number.isInteger(v.n) && v.n >= 0 && v.n <= max;
};

// ── Story checks (team-only notes; pure) ─────────────────────────────────────────────────────────────────
/** What one photo's read found (the server's evidence row business:photo:<slot>). */
export type BizPhotoFacts = {
   photo: string;
   matches_ask: boolean;
   read_on: string | null;
   numbers: Partial<Record<BizNumber, unknown>>;
};
/** Working days a month for "menu prices × plates" (6 days a week). */
export const BIZ_DAYS_A_MONTH = 26;
/** Two figures this far apart (either way) make a note a flag for the team. */
export const BIZ_FAR_OFF = 2;
/** A supplier receipt older than this (days before the photo was read) against "I restock weekly". */
export const BIZ_OLD_RECEIPT_DAYS = 31;

const peso = (n: number) =>
   `₱${Math.round(n)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
const posNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const isoDay = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
/** The middle price of a list (a menu's usual plate), or null. */
export const middlePrice = (v: unknown): number | null => {
   const list = (Array.isArray(v) ? v : [])
      .map(posNum)
      .filter((n): n is number => n != null)
      .sort((a, b) => a - b);
   if (!list.length) return null;
   const mid = Math.floor(list.length / 2);
   return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
};
const farOff = (a: number, b: number) => a > 0 && b > 0 && (a >= BIZ_FAR_OFF * b || b >= BIZ_FAR_OFF * a);
export type BizNote = { line: string; far: boolean };
/**
 * The story checks, worked out in code from what the photo reader found and what they said (no AI): each note
 * carries the two numbers; `far` = the two are 2× or more apart (a flag for the team). Nothing here is shown to the
 * borrower or changes a decision. Near-empty shelves vs high sales is not here: the small read does not judge how full
 * shelves are. Pure.
 *   - Food: the menu's middle price × plates on a normal day × 26 days vs the sales they said a month.
 *   - Sari-sari: "I restock weekly" vs a newest supplier receipt dated more than a month before the photo.
 *   - Online selling: the orders the dashboard (or orders list) shows this month vs the sales they said a month.
 */
export const bizNotes = (input: {
   type: unknown;
   photos: readonly BizPhotoFacts[];
   asks: Readonly<Record<string, { v?: unknown; n?: unknown } | undefined>>;
   saidPhp: number | null;
   saidWhat: string;
}): BizNote[] => {
   const out: BizNote[] = [];
   const photo = (id: string) => input.photos.find((p) => p.photo === id && p.matches_ask);
   const said = posNum(input.saidPhp);
   if (input.type === 'food') {
      const price = middlePrice(photo('menu')?.numbers.prices);
      const plates = posNum(input.asks.plates?.n);
      if (price != null && plates != null && said != null) {
         const month = price * plates * BIZ_DAYS_A_MONTH;
         out.push({
            line: `Menu × plates: about ${peso(month)} a month in sales (${peso(price)} a plate × ${plates} plates × ${BIZ_DAYS_A_MONTH} days); ${input.saidWhat} ${peso(said)}`,
            far: farOff(month, said)
         });
      }
   }
   if (input.type === 'sari' && input.asks.restock?.v === 'weekly') {
      const r = photo('receipt');
      const date = isoDay(r?.numbers.receipt_date);
      const on = isoDay(r?.read_on);
      if (date && on) {
         const age = daysBetween(date, on);
         if (age > BIZ_OLD_RECEIPT_DAYS)
            out.push({ line: `Says restocks weekly; newest supplier receipt is dated ${date}, ${age} days before the photo`, far: true });
      }
   }
   if (input.type === 'online' && said != null) {
      const orders = posNum(photo('dashboard')?.numbers.orders_total) ?? posNum(photo('orders')?.numbers.orders_total);
      if (orders != null)
         out.push({
            line: `Seller dashboard: ${peso(orders)} in orders this month; ${input.saidWhat} ${peso(said)}`,
            far: farOff(orders, said)
         });
   }
   return out;
};
