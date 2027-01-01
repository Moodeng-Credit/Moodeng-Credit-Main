// Income interview cards: every string the cards show that is not the engine's question itself (the
// questions and their wording levels come from src/lib/intake/interview.ts; Messenger and the team card use
// the same). Wording from the approved design, reg-cards/STRINGS.md (2026-11-30), EN + Taglish.
// TAGLISH: a DRAFT — needs native check (TAGLISH_STATUS) before it is called final.
import { MAX_VIDEO_TRIES } from '@/lib/intake/interview';
import type { ILang } from '@/lib/intake/interview';

export const TAGLISH_STATUS = 'needs native check';
type T = Record<ILang, string>;
export const CARD_STRINGS = {
   // shared
   name: { en: 'Moodeng', fil: 'Moodeng' },
   next: { en: 'Next', fil: 'Susunod' },
   cont: { en: 'Continue', fil: 'Tuloy' },
   send: { en: 'Send', fil: 'I-send' },
   okay: { en: 'Okay', fil: 'Okay' },
   typeInstead: { en: 'Type it instead', fil: 'I-type na lang' },
   typeHere: { en: 'Type here', fil: 'I-type dito' },
   byVideo: { en: 'Answer by video', fil: 'Sagutin sa video' },
   qOf: { en: 'Question {n} of about {m}', fil: 'Tanong {n} sa mga {m}' },
   vOf: { en: 'Video {n} of about {m}', fil: 'Video {n} sa mga {m}' },
   fbGot: { en: 'Got it. Thank you.', fil: 'Kuha ko. Salamat.' },
   fbHelps: { en: 'Thank you. That helps.', fil: 'Salamat. Malaking tulong.' },
   fbIdk: { en: 'That’s okay. Let’s keep going.', fil: 'Okay lang ’yan. Tuloy tayo.' },
   back: { en: 'Back', fil: 'Bumalik' },
   checking: { en: 'One moment…', fil: 'Sandali lang…' },
   // The interview could not be loaded (weak connection): InterviewStartCard.tsx.
   startFail: { en: 'The next questions did not load.', fil: 'Hindi na-load ang mga susunod na tanong.' },
   startSaved: {
      en: 'Your answers are saved. Check your internet, then try again.',
      fil: 'Naka-save ang mga sagot mo. I-check ang internet mo, tapos subukan ulit.'
   },
   startGoOn: { en: 'Go on without them', fil: 'Magpatuloy nang wala ang mga ito' },
   uploadFailed: {
      en: 'That didn’t go through. Try again, or tap “I don’t have one right now”.',
      fil: 'Hindi naipadala. Subukan ulit, o i-tap ang “Wala ako nito ngayon”.'
   },
   notSent: {
      en: 'Your answer did not reach me. Check your signal, then send it again.',
      fil: 'Hindi nakarating sa akin ang sagot mo. I-check ang signal mo, tapos ipadala ulit.' // FIL: native check
   },
   sendAgain: { en: 'Send it again', fil: 'Ipadala ulit' }, // FIL: native check
   goOnUnsaved: { en: 'Go on without it', fil: 'Magpatuloy nang wala ito' }, // FIL: native check
   tapInstead: {
      en: 'Show the answers to tap',
      fil: 'Ipakita ang mga sagot na pipiliin' // FIL: native check
   },
   lostPages: {
      en: 'The page was loaded again. Please pick your pictures again.',
      fil: 'Na-load ulit ang page. Piliin ulit ang mga picture mo.' // FIL: native check
   },
   lostClip: {
      en: 'The page was loaded again. Please record this answer again.',
      fil: 'Na-load ulit ang page. Paki-record ulit ang sagot na ito.' // FIL: native check
   },
   needPick: { en: 'Tap an answer first.', fil: 'Pumili muna ng sagot.' }, // FIL: native check
   needWords: { en: 'Type your answer first.', fil: 'I-type muna ang sagot mo.' }, // FIL: native check
   noPhoto: { en: 'I don’t have one right now', fil: 'Wala ako nito ngayon' },
   // 0 · receive
   kProof: { en: 'Your proof', fil: 'Proof mo' },
   docProof: { en: 'proof', fil: 'proof' },
   docBill: { en: 'bill', fil: 'bill' },
   docPhoto: { en: 'photo', fil: 'photo' },
   docHistory: { en: 'GCash history', fil: 'GCash history' },
   recvHi: { en: 'Hi! Put your income proof on my desk.', fil: 'Hi! Ilagay ang income proof mo sa mesa ko.' },
   recvN1: { en: 'A photo or a screenshot', fil: 'Photo o screenshot' },
   recvN2: { en: 'The whole page', fil: 'Buong page' },
   recvN3: { en: 'From this month or last month', fil: 'Ngayong buwan o last month' },
   recvBtn: { en: 'Add your proof', fil: 'Ilagay ang proof' },
   recvGot: { en: 'Got it. Thank you! Let me read it.', fil: 'Nakuha ko. Salamat! Babasahin ko.' },
   // 1 · reading
   kRead: { en: 'One moment', fil: 'Sandali lang' },
   read1: { en: 'Reading your {doc}…', fil: 'Binabasa ang {doc} mo…' },
   read2: { en: 'Checking the dates…', fil: 'Tinitingnan ang mga petsa…' },
   read3: { en: 'Adding it up…', fil: 'Kinukuwenta…' },
   readDone: { en: 'All read. Thank you for waiting!', fil: 'Nabasa ko na. Salamat sa paghihintay!' },
   readS1: { en: 'Reading', fil: 'Binabasa' },
   readS2: { en: 'Dates', fil: 'Mga petsa' },
   readS3: { en: 'Adding it up', fil: 'Kinukuwenta' },
   readCap: { en: 'Less than a minute. Keep this open.', fil: 'Wala pang isang minuto. Huwag isara.' },
   // 2 · three wordings
   qPre: { en: 'Sales are not the same as what you keep.', fil: 'Iba ang benta sa natitira sa’yo.' },
   think2: { en: 'Hmm, let me ask that a simpler way…', fil: 'Hmm, tanungin ko nang mas simple…' },
   think3: { en: 'No problem! Just tap the closest one.', fil: 'Okay lang! I-tap lang ang pinakamalapit.' },
   // payday answers (mapped onto the engine's option ids)
   qpDay: { en: 'Every day', fil: 'Araw-araw' },
   qpWeek: { en: 'Every week', fil: 'Linggo-linggo' },
   qp1530: { en: '15th and 30th', fil: 'Kinsenas at katapusan' },
   qpChanges: { en: 'It changes', fil: 'Pabago-bago' },
   // 3 · video
   vPre: { en: 'Now a short video. Just talk to me!', fil: 'Short video naman. Kausapin mo lang ako!' },
   vTip: { en: 'Stand where it’s bright. Just talk to Moodeng.', fil: 'Tumayo sa maliwanag. Kausapin lang si Moodeng.' },
   vLang: { en: 'Any language is okay', fil: 'Okay kahit anong wika' },
   vLen: { en: '15 to 45 seconds', fil: '15 hanggang 45 segundo' },
   vLenS: { en: '15 to 30 seconds', fil: '15 hanggang 30 segundo' },
   recTap: { en: 'Tap to record', fil: 'I-tap para mag-record' },
   recKeep: { en: 'I’m listening. Keep going…', fil: 'Nakikinig ako. Tuloy lang…' },
   recStop: { en: 'Tap to finish', fil: 'I-tap para tapusin' },
   recMore: { en: 'A little more. At least 15 seconds.', fil: 'Kaunti pa. Kahit 15 segundo man lang.' },
   recPill: { en: 'Recording', fil: 'Nagre-record' },
   vPrev: { en: 'Nice! Want to send this one?', fil: 'Ayos! Ito na ba ang ise-send?' },
   vPrevLast: { en: 'Nice! This one is good to send.', fil: 'Ayos! Ito na ang ise-send.' },
   vRetake: { en: 'Retake', fil: 'Ulitin' },
   vSending: { en: 'Sending your video…', fil: 'Sine-send ang video mo…' },
   vKeep: { en: 'Keep this open.', fil: 'Huwag isara.' },
   vSent: { en: 'Got it. Thank you!', fil: 'Nakuha ko. Salamat!' },
   vFail: { en: 'Oh no, that did not record. Not your fault!', fil: 'Naku, hindi na-record. Hindi mo kasalanan!' },
   vAgain: { en: 'Try again', fil: 'Subukan ulit' },
   vType: { en: 'Type instead', fil: 'I-type na lang' },
   // NEW 2026-12-01: a silent recording is not taken (src/lib/intake/voice.ts). Taglish NEEDS NATIVE CHECK.
   vSilent1: { en: 'I couldn’t hear you. Please answer out loud: {q}', fil: 'Hindi kita narinig. Sagutin nang malakas: {q}' },
   vSilent2: {
      en: 'Still no voice. This is not good: I need to hear your answer. {q}',
      fil: 'Wala pa ring boses. Hindi ito maganda: kailangan kong marinig ang sagot mo. {q}'
   },
   vSilent3: {
      en: 'I can’t send your application without your answer. Hold the phone close and talk for 10 seconds.',
      fil: 'Hindi ko ma-send ang application mo nang walang sagot mo. Ilapit ang phone at magsalita nang 10 segundo.'
   },
   vRecAgain: { en: 'Record again', fil: 'Mag-record ulit' },
   vTypePh: { en: 'Type your answer here', fil: 'I-type ang sagot mo dito' },
   // NEW 2026-12-16: our AI listened and made out no words (muffled, a loud TV). Taglish NEEDS NATIVE CHECK.
   vListen: { en: 'Thank you! Let me listen…', fil: 'Salamat! Pakikinggan ko…' },
   vUnheard: {
      en: 'I couldn’t hear you. Turn off the TV, hold the phone close and record again.',
      fil: 'Hindi kita narinig. Patayin ang TV, ilapit ang phone at mag-record ulit.'
   },
   // NEW 2026-12-20: recorded again after "I couldn't hear you", and our video AI could not read that one (it may
   // well have been heard): never "I still can't hear you". Taglish NEEDS NATIVE CHECK.
   vTypeToo: { en: 'Thank you! One more step: type your answer too.', fil: 'Salamat! Isa pang hakbang: i-type din ang sagot mo.' },
   // NEW 2026-12-20: a voice, but the words could not be made out (the sound check). Taglish NEEDS NATIVE CHECK.
   vUnclear: {
      en: 'I can hear you, but not clearly. Go somewhere quiet, hold the phone close, speak up and record again.',
      fil: 'Naririnig kita, pero hindi malinaw. Pumunta sa tahimik na lugar, ilapit ang phone, lakasan ang boses at mag-record ulit.'
   },
   vUnheardTip: { en: 'TV off. Phone close to your mouth.', fil: 'Patay ang TV. Phone malapit sa bibig.' },
   vUnheardType: {
      en: 'I still can’t hear you. No problem! Type your answer.',
      fil: 'Hindi pa rin kita marinig. Okay lang! I-type na lang ang sagot mo.'
   },
   // 3.10 addendum 2: when it cannot record here
   vChrome: { en: 'Open in Chrome to record', fil: 'Buksan sa Chrome para mag-record' },
   vPlay: { en: 'Your video, to watch before you send it', fil: 'Ang video mo, panoorin bago i-send' },
   // The existing PickerHelp box, in video words, on the video card.
   pkTitle: { en: 'Can’t record here? Open in Chrome to record', fil: 'Hindi maka-record dito? Buksan sa Chrome para mag-record' },
   pkCamera: { en: '🎥 Record with your phone’s camera', fil: '🎥 Mag-record gamit ang camera ng phone mo' },
   pkHint: { en: 'Your phone’s own camera opens. Record, then come back here.', fil: 'Bubukas ang camera ng phone mo. Mag-record, tapos bumalik dito.' },
   pkSettings: { en: 'Or let Messenger use your camera:', fil: 'O payagan ang Messenger na gamitin ang camera mo:' },
   pkPermission: { en: 'Camera', fil: 'Camera' },
   pkAllow: { en: 'Allow', fil: 'Allow' },
   pkChrome: { en: 'Open in Chrome to record (you may need to sign in again)', fil: 'Buksan sa Chrome para mag-record (baka kailangang mag-sign in ulit)' },
   vCameraApp: { en: 'Record with my camera app', fil: 'Mag-record gamit ang camera app' },
   // 4 · show me
   sPre: { en: 'One more video. This one is fun!', fil: 'Isa pang video. Masaya ’to!' },
   sI1: { en: 'Stall', fil: 'Tindahan' },
   sI2: { en: 'Tools', fil: 'Gamit' },
   sI3: { en: 'Tricycle', fil: 'Tricycle' },
   sI4: { en: 'Laptop', fil: 'Laptop' },
   sI5: { en: 'Pay app', fil: 'App ng sweldo' },
   sSayL: { en: 'Say this', fil: 'Sabihin ito' },
   sSay: { en: '“This is where I work.”', fil: '“Dito ako nagtatrabaho.”' },
   // 5 · said vs shown (engine option ids: proof_right, sales, cash, other_account)
   helpO1: { en: 'The proof is right', fil: 'Tama ang proof' },
   helpO2: { en: 'That was sales, not what I keep', fil: 'Benta ’yon, hindi ’yung natitira' },
   helpO3: { en: 'I get the rest in cash', fil: 'Cash ko nakukuha ang iba' },
   helpO4: { en: 'It’s in another account', fil: 'Nasa ibang account' },
   helpF2: { en: 'That happens a lot. Thank you!', fil: 'Madalas mangyari ’yan. Salamat!' },
   helpF3: { en: 'Okay. Thank you for telling me.', fil: 'Okay. Salamat sa pagsasabi.' },
   helpF4: { en: 'Okay! Let’s add that one too.', fil: 'Okay! Idagdag din natin ’yon.' },
   // 6 · follow-ups
   fT1: { en: 'You told me', fil: 'Sabi mo' },
   fT1b: { en: 'a month', fil: 'kada buwan' },
   fT2: { en: 'Came in', fil: 'Pumasok' },
   fT2b: { en: 'one time', fil: 'isang beses' },
   f1Team: { en: 'Money for my whole team', fil: 'Pera ng buong team' },
   f1Fb: { en: 'Ah, I see. Thank you!', fil: 'Ah, gets ko. Salamat!' },
   // They explained something: she looks at their papers again while this shows. FIL: native check
   fLook: { en: 'Thank you! Let me look at that again…', fil: 'Salamat! Titingnan ko ulit…' },
   // 7 · history, bill, other ways
   kMore: { en: 'A little more', fil: 'Kaunti pa' },
   hPre: { en: 'Next: your GCash history, last **30** days.', fil: 'Sunod: GCash history mo, huling **30** araw.' },
   hQ: { en: 'Screenshot each page. Add them all here.', fil: 'I-screenshot bawat page. Ilagay lahat dito.' },
   hS1: { en: 'GCash', fil: 'GCash' },
   hS2: { en: 'Transactions', fil: 'Transactions' },
   hS3: { en: 'Screenshot each page', fil: 'I-screenshot bawat page' },
   hNone: { en: 'No pages yet', fil: 'Wala pang page' },
   hN1: { en: '1 page added', fil: '1 page na' },
   hN: { en: '{n} pages added', fil: '{n} page na' },
   hFrom: { en: '30 days ago', fil: '30 araw ang nakaraan' },
   hTo: { en: 'Today', fil: 'Ngayon' },
   hAdd: { en: 'Add a page', fil: 'Maglagay ng page' },
   hMore: { en: '+ Add another page', fil: '+ Isa pang page' },
   hSend1: { en: 'Send 1 page', fil: 'I-send ang 1 page' },
   hSend: { en: 'Send {n} pages', fil: 'I-send ang {n} page' },
   hL1: { en: 'Nice! Now the next page.', fil: 'Ayos! Sunod na page naman.' },
   hL4: { en: 'That covers **30** days. Thank you!', fil: 'Kumpleto na ang **30** araw. Salamat!' },
   hFb: { en: 'Thank you! That is a big help.', fil: 'Salamat! Malaking tulong ’yan.' },
   altLink: { en: 'Don’t have that? Pick another way', fil: 'Wala ka niyan? Pumili ng iba' },
   bHi: { en: 'Now one bill from your home. Any kind.', fil: 'Ngayon, isang bill sa bahay. Kahit ano.' },
   bN1: { en: 'Electric, water, internet or phone', fil: 'Kuryente, tubig, internet o phone' },
   bN2: { en: 'The name and the date must show', fil: 'Kita dapat ang pangalan at petsa' },
   bBtn: { en: 'Add your bill', fil: 'Ilagay ang bill' },
   aLine: { en: 'No problem. Pick another way.', fil: 'Walang problema. Pumili ng ibang paraan.' },
   a1: { en: 'Employer chat + deposits', fil: 'Chat sa employer + deposits' },
   a1s: { en: 'Screenshots of both', fil: 'Screenshot ng dalawa' },
   a2: { en: 'Chat with your landlord', fil: 'Chat sa landlord mo' },
   a2s: { en: 'Where you talk about rent', fil: 'Kung saan pinag-uusapan ang upa' },
   a3: { en: 'Barangay certificate', fil: 'Barangay certificate' },
   a3s: { en: 'A clear photo', fil: 'Malinaw na photo' },
   a4: { en: 'Passbook photo', fil: 'Photo ng passbook' },
   a4s: { en: 'Your name and the last lines', fil: 'Pangalan mo at mga huling linya' },
   // the two explainable flags' other ways (help table: payment_plan, last_payment)
   a5: { en: 'Payment plan or part payment', fil: 'Payment plan o hulog' },
   a5s: { en: 'A screenshot of it', fil: 'Screenshot nito' },
   a6: { en: 'Your last payment receipt', fil: 'Resibo ng huli mong bayad' },
   a6s: { en: 'A screenshot or a photo', fil: 'Screenshot o photo' },
   aNone: { en: 'None of these', fil: 'Wala sa mga ito' },
   aFb: { en: 'Good choice!', fil: 'Ayos ’yan!' },
   oHi: { en: 'Okay! Put it on my desk.', fil: 'Okay! Ilagay sa mesa ko.' },
   oN1: { en: 'A clear photo or screenshot', fil: 'Malinaw na photo o screenshot' },
   oN2: { en: 'Your name must show', fil: 'Kita dapat ang pangalan mo' },
   oBtn: { en: 'Add photo', fil: 'Maglagay ng photo' },
   // 8 · betting read (engine option ids: bet_yes, bet_less, bet_not_me)
   btA: { en: 'Yes, about that', fil: 'Oo, mga ganyan' },
   btB: { en: 'No, it’s less', fil: 'Hindi, mas maliit' },
   btD: { en: 'That wasn’t me', fil: 'Hindi ako ’yon' },
   btFb: { en: 'Thank you for telling me.', fil: 'Salamat sa pagsasabi.' },
   // 9 · almost there / later
   kAlmost: { en: 'Almost there', fil: 'Malapit na' },
   alPre: { en: 'You’re almost there!', fil: 'Malapit ka na!' },
   alQHist: { en: 'One more thing would help: your GCash history this month.', fil: 'Isa pang makakatulong: GCash history mo ngayong buwan.' },
   alQBill: { en: 'One more thing would help: one bill from your home.', fil: 'Isa pang makakatulong: isang bill sa bahay mo.' },
   // The server's passbook wording says "e-wallet"; the card says it this way instead.
   alQPassbook: {
      en: 'No GCash history? That’s okay. Send a photo of your bank passbook pages for this month.',
      fil: 'Walang GCash history? Okay lang. Mag-send ng photo ng mga page ng bank passbook mo ngayong buwan.'
   },
   alNote: { en: 'This helps us say yes.', fil: 'Tulong ito para maka-oo kami.' },
   alAdd: { en: 'Add it now', fil: 'Ilagay ngayon' },
   alLater: { en: 'I’ll do it later', fil: 'Mamaya na lang' },
   alExplain: { en: 'Explain it in a few words instead', fil: 'Ipaliwanag na lang sa ilang salita' },
   alExplainVideo: { en: 'Or say it in a short video', fil: 'O sabihin sa maikling video' },
   alExplainPh: { en: 'What happened, and what you are doing about it', fil: 'Ano ang nangyari, at ano ang ginagawa mo tungkol dito' },
   ltLine: { en: 'No rush. I saved your spot!', fil: 'Walang rush. Naka-save ang puwesto mo!' },
   ltLab: { en: 'We will remind you once on Messenger', fil: 'Isang beses ka naming ire-remind sa Messenger' },
   // The one reminder, word for word as it is sent (HELP_COPY.nudge): always true, even if another round follows.
   ltMsg: { en: 'One more thing would help.', fil: 'Isa pang makakatulong.' },
   ltOpen: { en: 'Open', fil: 'Buksan' },
   ltOk: { en: 'Okay, see you soon', fil: 'Okay, kita tayo ulit' },
   // 11 · welcome back
   rsLine: { en: 'Welcome back! **{n}** things left.', fil: 'Welcome back! **{n}** na lang.' },
   rsLine1: { en: 'Welcome back! **1** thing left.', fil: 'Welcome back! **1** na lang.' },
   rs1: { en: 'Income proof', fil: 'Income proof' },
   rs2: { en: 'Your answers', fil: 'Mga sagot mo' },
   rs3: { en: 'GCash history', fil: 'GCash history' },
   rs4: { en: 'One bill', fil: 'Isang bill' },
   // 10 · endings
   kDone: { en: 'All done', fil: 'Tapos na' },
   setLine: { en: 'You’re set! I’ll invite you to a call when a slot opens.', fil: 'Ayos ka na! Iimbitahan kita sa call pag may bakante.' },
   setNote: { en: 'We’ll message you on Messenger.', fil: 'Ime-message ka namin sa Messenger.' },
   heldLine: { en: 'Thank you! A teammate will look at this.', fil: 'Salamat! Titingnan ito ng teammate namin.' },
   heldNote: { en: 'Nothing more to do now. We’ll message you on Messenger.', fil: 'Wala ka nang gagawin. Ime-message ka namin sa Messenger.' },
   nnLine: { en: 'Not now. But you can try again!', fil: 'Hindi pa ngayon. Pero puwede ulit!' },
   nnLab: { en: 'What would help next time', fil: 'Makakatulong sa susunod' },
   nn1: { en: 'A full 30 days of GCash history', fil: 'Buong 30 araw ng GCash history' },
   nn2: { en: 'One bill with a name and a date', fil: 'Isang bill na may pangalan at petsa' },
   nnProof: { en: 'A payslip or proof of your pay', fil: 'Payslip o proof ng sweldo' },
   nnLate: { en: 'Your late bill paid', fil: 'Bayad na ang late mong bill' },
   nnApp: { en: 'Your other loan payments on time', fil: 'On time ang bayad mo sa ibang utang' },
   nnFact: { en: 'Answers to all the questions', fil: 'Sagot sa lahat ng tanong' },
   nnDate: { en: 'You can try again on', fil: 'Puwede kang sumubok ulit sa' },
   clLine: { en: 'Good news! Your first limit is ready.', fil: 'Good news! Ready na ang first limit mo.' },
   clBtn: { en: 'Claim ${amt}', fil: 'Kunin ang ${amt}' },
   clSign: { en: 'Your limit', fil: 'Limit mo' },
   clDone: { en: 'It’s yours!', fil: 'Sa’yo na!' }
} as const satisfies Record<string, T>;
export type CardKey = keyof typeof CARD_STRINGS;
/** {x} filled in. */
export const fill = (s: string, vars: Record<string, string | number> = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** Recordings per video question (the engine's MAX_VIDEO_TRIES): after the last one, the answer in hand is sent. */
export const MAX_ATTEMPTS = MAX_VIDEO_TRIES;

/** The approved wording for engine options, by option id (the ids, and what is stored, never change). */
export const OPTION_WORDS: Record<string, CardKey> = {
   day: 'qpDay',
   week: 'qpWeek',
   d1530: 'qp1530',
   changes: 'qpChanges',
   proof_right: 'helpO1',
   sales: 'helpO2',
   cash: 'helpO3',
   other_account: 'helpO4',
   team: 'f1Team',
   bet_yes: 'btA',
   bet_less: 'btB',
   bet_not_me: 'btD'
};
