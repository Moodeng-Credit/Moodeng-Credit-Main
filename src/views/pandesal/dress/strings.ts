// The dressing room (/dress): every string, English + Filipino. Same table and rules as strings.ts (its test reads this one too):
// no amount or count is written into a sentence. NEEDS A NATIVE SPEAKER CHECK (2027-01-02)
import { fill, type PdlLang } from '@/views/pandesal/strings';

type Pair = { en: string; fil: string };

export const DRESS_STRINGS = {
   title: { en: 'Dress Moodeng', fil: 'Bihisan si Moodeng' },
   tile: {
      en: 'Outfits from the Philippines, Thailand, Cambodia and Indonesia',
      fil: 'Mga kasuotan mula Pilipinas, Thailand, Cambodia at Indonesia'
   },
   yours: { en: 'Your Moodeng', fil: 'Ang Moodeng mo' },
   nameLabel: { en: 'Her name', fil: 'Pangalan niya' },
   nameHint: { en: 'Name your Moodeng', fil: 'Pangalanan ang Moodeng mo' },
   save: { en: 'Save', fil: 'I-save' },
   nameBad: { en: 'Letters only, 2 to 14', fil: 'Mga letra lang, 2 hanggang 14' },
   s_head: { en: 'Head', fil: 'Ulo' },
   s_top: { en: 'Top', fil: 'Pang-itaas' },
   s_bottom: { en: 'Bottom', fil: 'Pang-ibaba' },
   s_feet: { en: 'Feet', fil: 'Paa' },
   s_neck: { en: 'Neck', fil: 'Leeg' },
   s_hands: { en: 'Jewellery', fil: 'Alahas' },
   s_held: { en: 'In her paw', fil: 'Hawak niya' },
   c_ph: { en: 'Philippines', fil: 'Pilipinas' },
   c_th: { en: 'Thailand', fil: 'Thailand' },
   c_kh: { en: 'Cambodia', fil: 'Cambodia' },
   c_id: { en: 'Indonesia', fil: 'Indonesia' },
   takeOff: { en: 'Take off', fil: 'Hubarin' },
   trying: { en: 'Trying it on', fil: 'Sinusukat lang' },
   surprise: { en: 'Surprise me', fil: 'Sorpresahin ako' },
   inBox: { en: 'Comes in a prize box', fil: 'Nasa prize box' },
   gold: { en: 'Pay on time {n} times in a row to earn this', fil: 'Magbayad nang on time nang {n} sunod-sunod para makuha ito' },
   gold1: { en: 'Pay on time once to earn this', fil: 'Magbayad nang on time nang isang beses para makuha ito' },
   goldMine: { en: 'Earned by paying on time', fil: 'Nakuha sa pagbabayad nang on time' },
   boxWaits: { en: 'A prize box is waiting', fil: 'May naghihintay na prize box' },
   boxOpen: { en: 'Open it', fil: 'Buksan' },
   boxWon: { en: 'You won the {thing}!', fil: 'Nanalo ka ng {thing}!' },
   boxWear: { en: 'Put it on', fil: 'Isuot na' },
   boxAll: { en: 'You have every piece. Here are {n} Pandesal.', fil: 'Nasa iyo na lahat. Heto ang {n} Pandesal.' },
   howStars: {
      en: 'A prize box for every {of} stars in Morning Rush: {n} of {of}',
      fil: 'May prize box sa bawat {of} bituin sa Morning Rush: {n} sa {of}'
   },
   howWeek: {
      en: 'A prize box for {of} days with Moodeng in one week: {n} of {of}',
      fil: 'May prize box sa {of} araw kasama si Moodeng sa isang linggo: {n} sa {of}'
   },
   notSaved: { en: 'That did not save. Try again.', fil: 'Hindi na-save. Subukan ulit.' },
   // the colours of a cloth piece (what a screen reader says)
   col_own: { en: 'Original', fil: 'Orihinal' },
   col_rose: { en: 'Rose', fil: 'Rosas' },
   col_blue: { en: 'Blue', fil: 'Asul' },
   col_green: { en: 'Green', fil: 'Berde' },
   col_purple: { en: 'Purple', fil: 'Lila' },
   col_yellow: { en: 'Yellow', fil: 'Dilaw' },
   col_red: { en: 'Red', fil: 'Pula' },
   // the photo booth
   photo: { en: 'Take a photo', fil: 'Mag-picture' },
   close: { en: 'Close-up', fil: 'Malapitan' },
   full: { en: 'Full', fil: 'Buong katawan' },
   pose: { en: 'Pose', fil: 'Pose' },
   backdrop: { en: 'Backdrop', fil: 'Background' },
   gold2: { en: '2 in a row', fil: '2 sunod-sunod' },
   share: { en: 'Share my Moodeng', fil: 'I-share ang Moodeng ko' },
   savePic: { en: 'Save picture', fil: 'I-save ang picture' },
   mine: { en: 'My Moodeng', fil: 'Ang Moodeng ko' },
   posterLine: { en: 'I build my credit with Moodeng Credit.', fil: 'Nagbubuo ako ng credit sa Moodeng Credit.' },
   caption: {
      en: 'This is {name}, my Moodeng. I build my credit with Moodeng Credit. {link}',
      fil: 'Ito si {name}, ang Moodeng ko. Nagbubuo ako ng credit sa Moodeng Credit. {link}'
   },
   captionNoName: {
      en: 'This is my Moodeng. I build my credit with Moodeng Credit. {link}',
      fil: 'Ito ang Moodeng ko. Nagbubuo ako ng credit sa Moodeng Credit. {link}'
   },
   shareGet: {
      en: 'Share it and get {n} Pandesal, once a week.',
      fil: 'I-share ito at makakuha ng {n} Pandesal, isang beses bawat linggo.'
   },
   shareGot: { en: 'Thank you! +{n} Pandesal', fil: 'Salamat! +{n} Pandesal' },
   shareDone: {
      en: "You got this week's {n} Pandesal. You can still share.",
      fil: 'Nakuha mo na ang {n} Pandesal ngayong linggo. Pwede ka pa ring mag-share.'
   },
   // the poses (dress_pieces ids without their place)
   smile: { en: 'smile', fil: 'ngiti' },
   finger_heart: { en: 'finger heart', fil: 'finger heart' },
   peace: { en: 'peace sign', fil: 'peace sign' },
   cheek_heart: { en: 'big heart', fil: 'malaking puso' },
   kiss: { en: 'flying kiss', fil: 'flying kiss' },
   cat_paws: { en: 'cat paws', fil: 'pusa-pusa' },
   shy: { en: 'shy', fil: 'nahihiya' },
   pogi: { en: 'pogi sign', fil: 'pogi sign' },
   wai: { en: 'wai', fil: 'wai' },
   cheer: { en: 'hooray', fil: 'yehey' },
   // the pieces (dress_pieces ids without their place)
   ph_camisa: { en: 'camisa de chino', fil: 'camisa de chino' },
   ph_kimona: { en: 'kimona', fil: 'kimona' },
   ph_barong: { en: 'barong Tagalog', fil: 'barong Tagalog' },
   ph_baro: { en: 'baro with butterfly sleeves', fil: 'baro na may butterfly sleeves' },
   id_kebaya: { en: 'pink kebaya', fil: 'pink na kebaya' },
   id_kebaya_white: { en: 'white kebaya', fil: 'puting kebaya' },
   id_bali_kebaya: { en: 'Balinese kebaya', fil: 'kebaya ng Bali' },
   id_batik_shirt: { en: 'batik shirt', fil: 'batik na polo' },
   th_blouse: { en: 'Thai silk blouse', fil: 'Thai na blusang seda' },
   th_sabai: { en: 'golden sabai', fil: 'gintong sabai' },
   kh_sbai: { en: 'pink sbai', fil: 'pink na sbai' },
   kh_blouse: { en: 'lace blouse', fil: 'blusang lace' },
   ph_saya: { en: 'saya', fil: 'saya' },
   ph_malong: { en: 'malong', fil: 'malong' },
   ph_patadyong: { en: 'patadyong', fil: 'patadyong' },
   ph_trousers: { en: 'black trousers', fil: 'itim na pantalon' },
   th_fisher: { en: 'fisherman trousers', fil: 'pantalon ng mangingisda' },
   th_phasin: { en: 'pha sin', fil: 'pha sin' },
   th_chongkraben: { en: 'chong kraben', fil: 'chong kraben' },
   id_sarong: { en: 'batik sarong', fil: 'batik sarong' },
   id_songket: { en: 'songket', fil: 'songket' },
   id_kamen: { en: 'Balinese kamen', fil: 'kamen ng Bali' },
   kh_hol: { en: 'sampot hol', fil: 'sampot hol' },
   kh_sampot: { en: 'red sampot', fil: 'pulang sampot' },
   ph_flowers: { en: 'sampaguita crown', fil: 'koronang sampaguita' },
   ph_salakot: { en: 'salakot', fil: 'salakot' },
   ph_tubao: { en: 'tubao', fil: 'tubao' },
   th_chada: { en: 'golden chada', fil: 'gintong chada' },
   th_garland: { en: "dancer's flowers", fil: 'bulaklak ng mananayaw' },
   kh_mokot: { en: 'apsara crown', fil: 'koronang apsara' },
   id_blangkon: { en: 'blangkon', fil: 'blangkon' },
   id_udeng: { en: 'udeng', fil: 'udeng' },
   id_flowers: { en: 'Balinese flower crown', fil: 'koronang bulaklak ng Bali' },
   ph_tamborin: { en: 'tamborin necklace', fil: 'kuwintas na tamborin' },
   th_malai: { en: 'jasmine garland', fil: 'kuwintas na sampaguita' },
   kh_krama: { en: 'krama scarf', fil: 'krama' },
   gold_bangles: { en: 'gold bangles', fil: 'gintong pulseras' },
   th_belt: { en: 'gold belt and armlets', fil: 'gintong sinturon at pulseras sa braso' },
   pearls: { en: 'pearls', fil: 'perlas' },
   th_nails: { en: "dancer's nails", fil: 'kuko ng mananayaw' },
   gold_rings: { en: 'gold rings', fil: 'gintong singsing' },
   kh_armlets: { en: "dancer's cuffs", fil: 'pulseras ng mananayaw' },
   th_umbrella: { en: 'paper umbrella', fil: 'payong na papel' },
   ph_abaniko: { en: 'abaniko', fil: 'abaniko' },
   ph_bayong: { en: 'bayong', fil: 'bayong' },
   ph_parol: { en: 'parol', fil: 'parol' },
   id_angklung: { en: 'angklung', fil: 'angklung' },
   ph_tsinelas: { en: 'tsinelas', fil: 'tsinelas' },
   ph_bakya: { en: 'bakya', fil: 'bakya' },
   abaca_sandals: { en: 'woven sandals', fil: 'sandalyas na abaka' }
} satisfies Record<string, Pair>;

export type DressKey = keyof typeof DRESS_STRINGS;
export const dt = (lang: PdlLang, key: DressKey, v?: Record<string, string | number>) => fill(DRESS_STRINGS[key][lang], v);
